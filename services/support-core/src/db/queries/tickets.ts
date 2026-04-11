// Ticket aggregate queries. Every function takes a `tx` from
// withRequestContext — never the global db — so RLS context is always set.
//
// Optimistic concurrency: updateStatus / assign accept an expected_version
// and bump version on success. Mismatch returns null; the gRPC handler maps
// that to FAILED_PRECONDITION (gRPC) / 412 (HTTP).
//
// Idempotency lives in src/lib/idempotency.ts against the idempotency_keys
// table — NOT in this file. Do not put it back in tickets.metadata.
import { and, desc, eq, inArray, lt, sql, type SQL } from "drizzle-orm";
import { tickets } from "../schema/tickets";
import type { Tx } from "../index";

export type TicketRow = typeof tickets.$inferSelect;
export type NewTicket = typeof tickets.$inferInsert;

export interface TicketFilters {
  statusIn?: string[];
  categoryIn?: string[];
  assigneeUserId?: string | null;
}

export interface PageParams {
  limit: number;
  /** Opaque cursor: ISO timestamp + id, base64-joined. */
  cursor?: string | null;
}

export interface PageResult<T> {
  rows: T[];
  nextCursor: string | null;
}

export async function getTicketByPublicId(
  tx: Tx,
  tenantId: string,
  publicId: string,
): Promise<TicketRow | null> {
  const [row] = await tx
    .select()
    .from(tickets)
    .where(and(eq(tickets.tenantId, tenantId), eq(tickets.publicId, publicId)))
    .limit(1);
  return row ?? null;
}

export async function getTicketById(
  tx: Tx,
  tenantId: string,
  ticketId: string,
): Promise<TicketRow | null> {
  const [row] = await tx
    .select()
    .from(tickets)
    .where(and(eq(tickets.tenantId, tenantId), eq(tickets.id, ticketId)))
    .limit(1);
  return row ?? null;
}

/**
 * Compute the next public_id for a tenant: TUR-{n}. Atomic UPSERT against
 * tenant_ticket_counters in the SAME tx as the ticket insert. Round-1
 * candidate trap: a naive MAX(public_id)+1 races under concurrent FileTicket
 * and silently produces gaps or duplicates. Do NOT replace this with a
 * select+insert; the spec requires monotonic, no-gap, no-dup IDs.
 */
export async function nextPublicId(
  tx: Tx,
  tenantId: string,
): Promise<string> {
  const result = await tx.execute<{ assigned: string }>(sql`
    INSERT INTO tenant_ticket_counters (tenant_id, next_value)
    VALUES (${tenantId}, 2)
    ON CONFLICT (tenant_id) DO UPDATE
      SET next_value = tenant_ticket_counters.next_value + 1,
          updated_at = now()
    RETURNING (next_value - 1)::text AS assigned
  `);
  const row = (result as unknown as Array<{ assigned: string }>)[0];
  if (!row) throw new Error("nextPublicId: counter upsert returned no row");
  return `TUR-${row.assigned}`;
}

export async function insertTicket(
  tx: Tx,
  values: NewTicket,
): Promise<TicketRow> {
  const [row] = await tx.insert(tickets).values(values).returning();
  if (!row) throw new Error("insertTicket: no row returned");
  return row;
}

/**
 * Optimistic-concurrency status update. Returns the new row, or null if
 * the expected_version did not match (caller maps to VERSION_CONFLICT).
 */
export async function updateStatus(
  tx: Tx,
  tenantId: string,
  ticketId: string,
  newStatus: string,
  expectedVersion: number,
  now: Date,
): Promise<TicketRow | null> {
  const stamps: Partial<TicketRow> = { status: newStatus, updatedAt: now };
  if (newStatus === "in_progress") stamps.ackedAt = now;
  if (newStatus === "resolved") stamps.resolvedAt = now;
  if (newStatus === "closed") stamps.closedAt = now;

  const [row] = await tx
    .update(tickets)
    .set({
      ...stamps,
      version: sql`${tickets.version} + 1`,
    })
    .where(
      and(
        eq(tickets.tenantId, tenantId),
        eq(tickets.id, ticketId),
        eq(tickets.version, expectedVersion),
      ),
    )
    .returning();
  return row ?? null;
}

export async function assign(
  tx: Tx,
  tenantId: string,
  ticketId: string,
  assigneeUserId: string | null,
  expectedVersion: number,
  now: Date,
): Promise<TicketRow | null> {
  const [row] = await tx
    .update(tickets)
    .set({
      assignedUserId: assigneeUserId,
      updatedAt: now,
      version: sql`${tickets.version} + 1`,
    })
    .where(
      and(
        eq(tickets.tenantId, tenantId),
        eq(tickets.id, ticketId),
        eq(tickets.version, expectedVersion),
      ),
    )
    .returning();
  return row ?? null;
}

export async function listTickets(
  tx: Tx,
  tenantId: string,
  filters: TicketFilters,
  page: PageParams,
): Promise<PageResult<TicketRow>> {
  const where: SQL[] = [eq(tickets.tenantId, tenantId)];
  if (filters.statusIn?.length) where.push(inArray(tickets.status, filters.statusIn));
  if (filters.categoryIn?.length)
    where.push(inArray(tickets.category, filters.categoryIn));
  if (filters.assigneeUserId)
    where.push(eq(tickets.assignedUserId, filters.assigneeUserId));

  if (page.cursor) {
    const decoded = decodeCursor(page.cursor);
    if (decoded) {
      where.push(
        sql`(${tickets.createdAt}, ${tickets.id}) < (${decoded.createdAt}, ${decoded.id})`,
      );
    }
  }

  const rows = await tx
    .select()
    .from(tickets)
    .where(and(...where))
    .orderBy(desc(tickets.createdAt), desc(tickets.id))
    .limit(page.limit + 1);

  const hasMore = rows.length > page.limit;
  const trimmed = hasMore ? rows.slice(0, page.limit) : rows;
  const last = trimmed[trimmed.length - 1];
  const nextCursor =
    hasMore && last ? encodeCursor(last.createdAt, last.id) : null;
  return { rows: trimmed, nextCursor };
}

/**
 * Bump severity one rung. Used by the SLA sweeper. Returns the new row, or
 * the row unchanged if already at the top rung. Idempotency is enforced
 * upstream by the events table — see the worker for the (ticket_id, kind)
 * guard. Also bumps version so any in-flight optimistic update will conflict
 * and re-read.
 */
export async function bumpSeverity(
  tx: Tx,
  tenantId: string,
  ticketId: string,
  newSeverity: string,
  now: Date,
): Promise<TicketRow | null> {
  const [row] = await tx
    .update(tickets)
    .set({
      severity: newSeverity,
      updatedAt: now,
      version: sql`${tickets.version} + 1`,
    })
    .where(and(eq(tickets.tenantId, tenantId), eq(tickets.id, ticketId)))
    .returning();
  return row ?? null;
}

export const SEVERITY_LADDER = ["low", "normal", "high", "urgent"] as const;
export function nextSeverity(current: string): string {
  const idx = SEVERITY_LADDER.indexOf(current as (typeof SEVERITY_LADDER)[number]);
  if (idx < 0 || idx === SEVERITY_LADDER.length - 1) return "urgent";
  return SEVERITY_LADDER[idx + 1]!;
}

/** Cross-tenant scan used by the SLA worker. */
export async function findSlaBreaches(
  tx: Tx,
  now: Date,
): Promise<
  Array<
    Pick<
      TicketRow,
      | "id"
      | "tenantId"
      | "publicId"
      | "severity"
      | "slaAckDueAt"
      | "slaResolveDueAt"
      | "ackedAt"
      | "resolvedAt"
    >
  >
> {
  // postgres-js doesn't auto-coerce raw Date objects passed through
  // drizzle's `sql` template literals — only typed columns get the
  // automatic timestamptz coercion. Interpolate as an ISO string and
  // cast on the SQL side; timestamptz happily accepts that form.
  const nowIso = now.toISOString();
  const rows = await tx
    .select({
      id: tickets.id,
      tenantId: tickets.tenantId,
      publicId: tickets.publicId,
      severity: tickets.severity,
      slaAckDueAt: tickets.slaAckDueAt,
      slaResolveDueAt: tickets.slaResolveDueAt,
      ackedAt: tickets.ackedAt,
      resolvedAt: tickets.resolvedAt,
    })
    .from(tickets)
    .where(
      and(
        sql`${tickets.status} NOT IN ('resolved','closed')`,
        sql`((${tickets.slaAckDueAt} IS NOT NULL AND ${tickets.slaAckDueAt} < ${nowIso}::timestamptz AND ${tickets.ackedAt} IS NULL)
          OR (${tickets.slaResolveDueAt} IS NOT NULL AND ${tickets.slaResolveDueAt} < ${nowIso}::timestamptz AND ${tickets.resolvedAt} IS NULL))`,
      ),
    )
    .limit(500);
  return rows;
}

function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`, "utf8").toString("base64url");
}
function decodeCursor(token: string): { createdAt: Date; id: string } | null {
  try {
    const raw = Buffer.from(token, "base64url").toString("utf8");
    const [iso, id] = raw.split("|");
    if (!iso || !id) return null;
    return { createdAt: new Date(iso), id };
  } catch {
    return null;
  }
}
