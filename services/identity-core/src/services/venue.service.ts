// Venue domain service. Manages venues (platform + organizer-owned),
// sections, and auto-generated seats. Every mutation is idempotent
// and triggers downstream sync via the venue-sync worker.

import { Venue, Section, Seat } from "@/models";
import { withOwnerTxn, withTenantTxn, type RequestContext } from "@/db/session";
import { runIdempotent, type IdemResult } from "./idempotency";
import {
  notFound,
  versionConflict,
  invalidArgument,
  DomainError,
  ErrorCode,
} from "@/lib/errors";
import { computeSeatPositions } from "@/lib/seat-position";
import { venueLayoutSchema, sectionLayoutSchema } from "@/lib/schemas/layout";
import { enqueueVenueSync, enqueueSectionSync } from "@/workers/queue";
import type { Transaction } from "sequelize";

// ── DTOs ──

export interface VenueDTO {
  venue_id: string;
  name: string;
  slug: string;
  city: string;
  country: string;
  timezone: string;
  owner_type: "platform" | "organizer";
  tenant_id: string | null;
  layout: Record<string, unknown>;
  version: number;
  section_count?: number;
  total_seat_count?: number;
  created_at: string;
  updated_at: string;
}

export interface SectionDTO {
  section_id: string;
  venue_id: string;
  name: string;
  kind: string;
  capacity: number | null;
  layout: Record<string, unknown>;
  seat_count: number;
  version: number;
  created_at: string;
}

export interface SeatDTO {
  seat_id: string;
  section_id: string;
  label: string;
  row: string;
  number: number;
  position: { x: number; y: number } | null;
  created_at: string;
}

function toVenueDTO(
  v: Venue,
  sectionCount?: number,
  seatCount?: number,
): VenueDTO {
  return {
    venue_id: v.id,
    name: v.name,
    slug: v.slug,
    city: v.city,
    country: v.country,
    timezone: v.timezone,
    owner_type: v.tenant_id ? "organizer" : "platform",
    tenant_id: v.tenant_id,
    layout: v.layout,
    version: Number(v.version),
    section_count: sectionCount,
    total_seat_count: seatCount,
    created_at: (v.get("createdAt") as Date).toISOString(),
    updated_at: (v.get("updatedAt") as Date).toISOString(),
  };
}

function toSectionDTO(s: Section, seatCount: number): SectionDTO {
  return {
    section_id: s.id,
    venue_id: s.venue_id,
    name: s.name,
    kind: s.kind,
    capacity: s.capacity ?? null,
    layout: s.layout,
    seat_count: seatCount,
    version: Number(s.version),
    created_at: (s.get("createdAt") as Date).toISOString(),
  };
}

function toSeatDTO(s: Seat): SeatDTO {
  return {
    seat_id: s.id,
    section_id: s.section_id,
    label: s.label,
    row: s.row,
    number: s.number,
    position: s.position,
    created_at: (s.get("createdAt") as Date).toISOString(),
  };
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

// ── Venue CRUD ──

export async function createVenue(
  ctx: RequestContext,
  input: {
    name: string;
    city: string;
    country: string;
    timezone: string;
    owner_type: "platform" | "organizer";
    layout?: Record<string, unknown>;
  },
): Promise<IdemResult<{ venue: VenueDTO }>> {
  if (!input.name) throw invalidArgument("name required", "name");
  if (!input.city) throw invalidArgument("city required", "city");
  if (!input.country) throw invalidArgument("country required", "country");
  if (input.country.length !== 2) throw invalidArgument("country must be a 2-letter ISO 3166-1 code (e.g. US)", "country");
  if (!input.timezone) throw invalidArgument("timezone required", "timezone");

  if (input.layout && Object.keys(input.layout).length > 0) {
    const parsed = venueLayoutSchema.safeParse(input.layout);
    if (!parsed.success) {
      throw invalidArgument(
        `invalid layout: ${parsed.error.message}`,
        "layout",
      );
    }
  }

  const tenantId = input.owner_type === "organizer" ? ctx.tenant_id : null;
  if (input.owner_type === "organizer" && !tenantId) {
    throw invalidArgument(
      "X-Tenant-Id required for organizer venues",
      "tenant_id",
    );
  }

  return withOwnerTxn(async (txn) => {
    return runIdempotent<{ venue: VenueDTO }>(
      txn,
      ctx.idempotency_key,
      "create-venue",
      input,
      async () => {
        const slug = slugify(input.name);
        const v = await Venue.create(
          {
            name: input.name,
            slug,
            city: input.city,
            country: input.country,
            timezone: input.timezone,
            tenant_id: tenantId,
            layout: input.layout ?? {},
            version: 1,
          },
          { transaction: txn },
        );
        await enqueueVenueSync({ venue_id: v.id, correlation_id: ctx.idempotency_key });
        return { venue: toVenueDTO(v) };
      },
    );
  });
}

export async function getVenue(venueId: string): Promise<VenueDTO> {
  return withOwnerTxn(async (txn) => {
    const v = await Venue.findByPk(venueId, {
      include: [{ model: Section, include: [Seat] }],
      transaction: txn,
    });
    if (!v) throw notFound("venue", venueId);
    const sectionCount = v.sections?.length ?? 0;
    const seatCount =
      v.sections?.reduce((sum, s) => sum + (s.seats?.length ?? 0), 0) ?? 0;
    return toVenueDTO(v, sectionCount, seatCount);
  });
}

export interface ListVenuesFilter {
  owner_type?: "platform" | "organizer" | "all";
  tenant_id?: string;
  limit?: number;
  cursor?: string;
}

export async function listVenues(
  ctx: RequestContext,
  filters: ListVenuesFilter,
): Promise<{ data: VenueDTO[]; pagination: { next_cursor: string | null } }> {
  const limit = Math.min(filters.limit ?? 50, 100);

  return withOwnerTxn(async (txn) => {
    const where: Record<string, unknown> = {};

    if (filters.owner_type === "platform") {
      where.tenant_id = null;
    } else if (filters.owner_type === "organizer") {
      if (filters.tenant_id) {
        where.tenant_id = filters.tenant_id;
      } else if (ctx.tenant_id) {
        where.tenant_id = ctx.tenant_id;
      }
    }
    // 'all' or unset: show platform + caller's tenant venues
    // For non-admin callers, RLS handles the filtering at DB level.
    // Since we use withOwnerTxn (BYPASSRLS), we filter in application code:
    if (!filters.owner_type || filters.owner_type === "all") {
      if (ctx.tenant_id) {
        const { Op } = require("sequelize");
        where.tenant_id = { [Op.or]: [null, ctx.tenant_id] };
      }
      // Admin with no tenant_id sees all (no filter)
    }

    if (filters.cursor) {
      const { Op } = require("sequelize");
      where.created_at = { [Op.lt]: new Date(filters.cursor) };
    }

    const venues = await Venue.findAll({
      where,
      order: [["created_at", "DESC"]],
      limit: limit + 1,
      transaction: txn,
    });

    const hasMore = venues.length > limit;
    const page = hasMore ? venues.slice(0, limit) : venues;
    const nextCursor = hasMore
      ? (page[page.length - 1]!.get("createdAt") as Date).toISOString()
      : null;

    return {
      data: page.map((v) => toVenueDTO(v)),
      pagination: { next_cursor: nextCursor },
    };
  });
}

export async function updateVenue(
  ctx: RequestContext,
  venueId: string,
  input: {
    name?: string;
    city?: string;
    country?: string;
    timezone?: string;
    layout?: Record<string, unknown>;
    expected_version: number;
  },
): Promise<IdemResult<{ venue: VenueDTO }>> {
  if (input.layout && Object.keys(input.layout).length > 0) {
    const parsed = venueLayoutSchema.safeParse(input.layout);
    if (!parsed.success) {
      throw invalidArgument(
        `invalid layout: ${parsed.error.message}`,
        "layout",
      );
    }
  }

  return withOwnerTxn(async (txn) => {
    return runIdempotent<{ venue: VenueDTO }>(
      txn,
      ctx.idempotency_key,
      "update-venue",
      { venueId, ...input },
      async () => {
        if (input.country && input.country.length !== 2) {
          throw invalidArgument("country must be a 2-letter ISO 3166-1 code (e.g. US)", "country");
        }

        const patch: Record<string, unknown> = {
          version: input.expected_version + 1,
        };
        if (input.name) patch.name = input.name;
        if (input.city) patch.city = input.city;
        if (input.country) patch.country = input.country;
        if (input.timezone) patch.timezone = input.timezone;
        if (input.layout) patch.layout = input.layout;

        const [count, rows] = await Venue.update(patch, {
          where: { id: venueId, version: input.expected_version },
          returning: true,
          transaction: txn,
        });
        if (count === 0) {
          const existing = await Venue.findByPk(venueId, { transaction: txn });
          if (!existing) throw notFound("venue", venueId);
          throw versionConflict(
            "venue",
            input.expected_version,
            Number(existing.version),
          );
        }
        await enqueueVenueSync({ venue_id: venueId, correlation_id: ctx.idempotency_key });
        return { venue: toVenueDTO(rows[0]!) };
      },
    );
  });
}

// ── Section CRUD ──

export async function listSections(venueId: string): Promise<SectionDTO[]> {
  return withOwnerTxn(async (txn) => {
    const venue = await Venue.findByPk(venueId, { transaction: txn });
    if (!venue) throw notFound("venue", venueId);

    const sections = await Section.findAll({
      where: { venue_id: venueId },
      transaction: txn,
    });

    const result: SectionDTO[] = [];
    for (const s of sections) {
      const seatCount = await Seat.count({
        where: { section_id: s.id },
        transaction: txn,
      });
      result.push(toSectionDTO(s, seatCount));
    }
    return result;
  });
}

export async function createSection(
  ctx: RequestContext,
  venueId: string,
  input: {
    name: string;
    kind: "reserved" | "ga";
    capacity?: number;
    layout?: Record<string, unknown>;
  },
): Promise<IdemResult<{ section: SectionDTO }>> {
  if (!input.name) throw invalidArgument("name required", "name");
  if (!["reserved", "ga"].includes(input.kind)) {
    throw invalidArgument("kind must be reserved or ga", "kind");
  }

  let validatedLayout = input.layout ?? {};
  if (input.layout && Object.keys(input.layout).length > 0) {
    const parsed = sectionLayoutSchema.safeParse(input.layout);
    if (!parsed.success) {
      throw invalidArgument(
        `invalid layout: ${parsed.error.message}`,
        "layout",
      );
    }
    validatedLayout = parsed.data;
  }

  return withOwnerTxn(async (txn) => {
    return runIdempotent<{ section: SectionDTO }>(
      txn,
      ctx.idempotency_key,
      "create-section",
      { venueId, ...input },
      async () => {
        const venue = await Venue.findByPk(venueId, { transaction: txn });
        if (!venue) throw notFound("venue", venueId);

        const capacity =
          input.kind === "ga"
            ? (input.capacity ?? 0)
            : ((validatedLayout as any).rows ?? 0) *
              ((validatedLayout as any).seats_per_row ?? 0);

        const section = await Section.create(
          {
            venue_id: venueId,
            name: input.name,
            kind: input.kind,
            capacity: capacity || null,
            layout: validatedLayout,
            version: 1,
          },
          { transaction: txn },
        );

        let seatCount = 0;
        if (
          input.kind === "reserved" &&
          (validatedLayout as any).rows &&
          (validatedLayout as any).seats_per_row
        ) {
          const seats = computeSeatPositions(validatedLayout as any);
          if (seats.length > 0) {
            await Seat.bulkCreate(
              seats.map((s) => ({
                section_id: section.id,
                label: s.label,
                row: s.row,
                number: s.number,
                position: s.position,
              })),
              { transaction: txn },
            );
            seatCount = seats.length;
          }
        }

        await enqueueSectionSync({ section_id: section.id, correlation_id: ctx.idempotency_key });
        return { section: toSectionDTO(section, seatCount) };
      },
    );
  });
}

export async function updateSection(
  ctx: RequestContext,
  venueId: string,
  sectionId: string,
  input: {
    name?: string;
    kind?: "reserved" | "ga";
    capacity?: number;
    layout?: Record<string, unknown>;
    expected_version: number;
  },
): Promise<IdemResult<{ section: SectionDTO }>> {
  if (input.layout && Object.keys(input.layout).length > 0) {
    const parsed = sectionLayoutSchema.safeParse(input.layout);
    if (!parsed.success) {
      throw invalidArgument(
        `invalid layout: ${parsed.error.message}`,
        "layout",
      );
    }
  }

  return withOwnerTxn(async (txn) => {
    return runIdempotent<{ section: SectionDTO }>(
      txn,
      ctx.idempotency_key,
      "update-section",
      { venueId, sectionId, ...input },
      async () => {
        const section = await Section.findOne({
          where: { id: sectionId, venue_id: venueId },
          transaction: txn,
        });
        if (!section) throw notFound("section", sectionId);

        const layoutChanged =
          input.layout &&
          ((input.layout as any).rows !== undefined ||
            (input.layout as any).seats_per_row !== undefined);

        // If grid params change on a reserved section, or kind changes,
        // check no events reference it.
        const structuralChange =
          (layoutChanged && section.kind === "reserved") ||
          (input.kind !== undefined && input.kind !== section.kind);
        if (structuralChange) {
          const sequelize = (await import("@/db/sequelize")).default;
          const [results] = await sequelize.query(
            `SELECT 1 FROM event_tier_sections WHERE section_id = $1 LIMIT 1`,
            { bind: [sectionId], transaction: txn },
          );
          if ((results as any[]).length > 0) {
            throw new DomainError(
              ErrorCode.FAILED_PRECONDITION,
              "section is in use by events, cannot change structural configuration",
            );
          }
        }

        if (input.kind !== undefined && !["reserved", "ga"].includes(input.kind)) {
          throw invalidArgument("kind must be reserved or ga", "kind");
        }

        const patch: Record<string, unknown> = {
          version: input.expected_version + 1,
        };
        if (input.name) patch.name = input.name;
        if (input.kind !== undefined) patch.kind = input.kind;
        if (input.capacity !== undefined) patch.capacity = input.capacity;
        if (input.layout) patch.layout = input.layout;

        const [count, rows] = await Section.update(patch, {
          where: { id: sectionId, version: input.expected_version },
          returning: true,
          transaction: txn,
        });

        if (count === 0) {
          throw versionConflict(
            "section",
            input.expected_version,
            Number(section.version),
          );
        }

        // Regenerate seats if grid changed on a reserved section
        const effectiveKind = input.kind ?? section.kind;
        if (layoutChanged && effectiveKind === "reserved") {
          await Seat.destroy({
            where: { section_id: sectionId },
            transaction: txn,
          });
          const newLayout = { ...section.layout, ...input.layout };
          const seats = computeSeatPositions(newLayout as any);
          if (seats.length > 0) {
            await Seat.bulkCreate(
              seats.map((s) => ({
                section_id: sectionId,
                label: s.label,
                row: s.row,
                number: s.number,
                position: s.position,
              })),
              { transaction: txn },
            );
          }
        }

        const seatCount = await Seat.count({
          where: { section_id: sectionId },
          transaction: txn,
        });
        await enqueueSectionSync({ section_id: sectionId, correlation_id: ctx.idempotency_key });
        return { section: toSectionDTO(rows[0]!, seatCount) };
      },
    );
  });
}

export async function deleteSection(
  venueId: string,
  sectionId: string,
): Promise<void> {
  return withOwnerTxn(async (txn) => {
    const section = await Section.findOne({
      where: { id: sectionId, venue_id: venueId },
      transaction: txn,
    });
    if (!section) throw notFound("section", sectionId);

    // Precondition: no events reference this section
    const sequelize = (await import("@/db/sequelize")).default;
    const [results] = await sequelize.query(
      `SELECT 1 FROM event_tier_sections WHERE section_id = $1 LIMIT 1`,
      { bind: [sectionId], transaction: txn },
    );
    if ((results as any[]).length > 0) {
      throw new DomainError(
        ErrorCode.FAILED_PRECONDITION,
        "section is in use by events, cannot delete",
      );
    }

    // Cascade: seats are deleted by ON DELETE CASCADE
    await section.destroy({ transaction: txn });
  });
}

// ── Seats ──

export async function listSeats(
  venueId: string,
  sectionId: string,
): Promise<SeatDTO[]> {
  return withOwnerTxn(async (txn) => {
    const section = await Section.findOne({
      where: { id: sectionId, venue_id: venueId },
      transaction: txn,
    });
    if (!section) throw notFound("section", sectionId);

    const seats = await Seat.findAll({
      where: { section_id: sectionId },
      order: [
        ["row", "ASC"],
        ["number", "ASC"],
      ],
      transaction: txn,
    });
    return seats.map(toSeatDTO);
  });
}
