// Venue REST routes.
//
// Surfaces:
//   GET    /v1/venues                               — list venues
//   POST   /v1/venues                               — create venue
//   GET    /v1/venues/:venueId                       — get venue detail
//   PUT    /v1/venues/:venueId                       — update venue
//   GET    /v1/venues/:venueId/sections              — list sections
//   POST   /v1/venues/:venueId/sections              — create section
//   PUT    /v1/venues/:venueId/sections/:sectionId   — update section
//   DELETE /v1/venues/:venueId/sections/:sectionId   — delete section
//   GET    /v1/venues/:venueId/sections/:sectionId/seats — list seats

import { Router } from "express";
import { requireStaff, requireTenantAdmin } from "../middleware/auth";
import { asyncHandler } from "../middleware/error";
import { buildCtx } from "../lib/request-context";
import * as venueSvc from "@/services/venue.service";

const router = Router();

// ── Venues ──

router.get(
  "/v1/venues",
  requireStaff,
  asyncHandler(async (req, res) => {
    const ctx = buildCtx(req, { tenantId: req.header("x-tenant-id") });
    const result = await venueSvc.listVenues(ctx, {
      owner_type: (req.query.owner_type as any) || "all",
      tenant_id: req.query.tenant_id as string | undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      cursor: req.query.cursor as string | undefined,
    });
    res.json(result);
  }),
);

router.post(
  "/v1/venues",
  requireTenantAdmin,
  asyncHandler(async (req, res) => {
    const tenantId = req.header("x-tenant-id") || "";
    const ctx = buildCtx(req, { tenantId, mutating: true });
    const body = req.body ?? {};
    const result = await venueSvc.createVenue(ctx, {
      name: body.name,
      city: body.city,
      country: body.country,
      timezone: body.timezone,
      owner_type: body.owner_type ?? "organizer",
      layout: body.layout,
    });
    res.status(result.replayed ? 200 : 201).json(result.value);
  }),
);

router.get(
  "/v1/venues/:venueId",
  requireStaff,
  asyncHandler(async (req, res) => {
    const venue = await venueSvc.getVenue(req.params.venueId);
    res.json(venue);
  }),
);

router.put(
  "/v1/venues/:venueId",
  requireTenantAdmin,
  asyncHandler(async (req, res) => {
    const tenantId = req.header("x-tenant-id") || "";
    const ctx = buildCtx(req, { tenantId, mutating: true });
    const body = req.body ?? {};
    const result = await venueSvc.updateVenue(ctx, req.params.venueId, {
      name: body.name,
      city: body.city,
      country: body.country,
      timezone: body.timezone,
      layout: body.layout,
      expected_version: Number(body.expected_version),
    });
    res.status(result.replayed ? 200 : 200).json(result.value);
  }),
);

// ── Sections ──

router.get(
  "/v1/venues/:venueId/sections",
  requireStaff,
  asyncHandler(async (req, res) => {
    const sections = await venueSvc.listSections(req.params.venueId);
    res.json({ data: sections });
  }),
);

router.post(
  "/v1/venues/:venueId/sections",
  requireTenantAdmin,
  asyncHandler(async (req, res) => {
    const tenantId = req.header("x-tenant-id") || "";
    const ctx = buildCtx(req, { tenantId, mutating: true });
    const body = req.body ?? {};
    const result = await venueSvc.createSection(ctx, req.params.venueId, {
      name: body.name,
      kind: body.kind,
      capacity: body.capacity,
      layout: body.layout,
    });
    res.status(result.replayed ? 200 : 201).json(result.value);
  }),
);

router.put(
  "/v1/venues/:venueId/sections/:sectionId",
  requireTenantAdmin,
  asyncHandler(async (req, res) => {
    const tenantId = req.header("x-tenant-id") || "";
    const ctx = buildCtx(req, { tenantId, mutating: true });
    const body = req.body ?? {};
    const result = await venueSvc.updateSection(
      ctx,
      req.params.venueId,
      req.params.sectionId,
      {
        name: body.name,
        kind: body.kind,
        capacity: body.capacity != null ? Number(body.capacity) : undefined,
        layout: body.layout,
        expected_version: Number(body.expected_version),
      },
    );
    res.json(result.value);
  }),
);

router.delete(
  "/v1/venues/:venueId/sections/:sectionId",
  requireTenantAdmin,
  asyncHandler(async (req, res) => {
    await venueSvc.deleteSection(req.params.venueId, req.params.sectionId);
    res.status(204).send();
  }),
);

// ── Seats ──

router.get(
  "/v1/venues/:venueId/sections/:sectionId/seats",
  requireStaff,
  asyncHandler(async (req, res) => {
    const seats = await venueSvc.listSeats(
      req.params.venueId,
      req.params.sectionId,
    );
    res.json({ data: seats });
  }),
);

export default router;
