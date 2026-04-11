# Ownership Model: Venues, Sections, Tiers, Seats, Buyers, Organizers

Multi-tenancy in Turnstyle is not uniform. Some entities are per-tenant, some are platform-global, and some are per-event. Getting this right is a prerequisite for reading the RLS policies, the catalog schema, and the hold / ticket model. This doc is the canonical statement of who owns what.

## Tenants are organizers

One organizer is one tenant is one `tenant_id` is one RLS scope. There is no separate "organization" or "company" concept above tenants; the organizer *is* the tenant. Memberships map users onto tenants with a role slug (`owner`, `admin`, `support_agent`, `box_office`).

## Venues are platform-owned and shared

A venue is a physical place. Phoenix Auditorium exists once globally. Every organizer that runs an event there references the same venue row. Venues have no `tenant_id`. Organizers get read access to venue rows and write access only through platform admin tools that do not exist in this repo.

The alternative — a venue per tenant — was rejected because it multiplies canonical data, makes seat identity ambiguous across tenants (is this seat in Phoenix A12 the same "seat" if two organizers have booked the same night?), and produces the wrong shape for the redemption story (`scanner-ingest` scans at a venue, not a tenant).

## Sections are physical and owned by the venue

A section is a contiguous block of seats inside a venue — "Orchestra Left", "Upper Balcony". Sections are immutable once created. They have no `tenant_id`; they belong to the venue.

Seats are the atoms inside a section. Seats are also platform-owned and immutable. A seat has a stable identity across events — seat `phoenix_A12` is always the same physical chair.

## Tiers are logical and per-event, owned by the organizer

This is where tenancy comes back in. A tier is the organizer's pricing construct: "Gold", "Silver", "Floor GA". Tiers are scoped to a single event and carry the price. An event is owned by a tenant and so are its tiers.

Two organizers running separate events in the same venue will each define their own tiers. The same physical section can be "Gold" in one event and "Silver" in another.

The mapping from sections to tiers for a specific event is stored in an `event_tier_sections` join table on `box-office`, tenant-scoped by event. This is the one place where the platform-owned physical world (venue, sections, seats) meets the tenant-owned logical world (events, tiers, prices).

## Reserved seating and general admission: both supported

Tiers come in two flavours:

* **Reserved seating** — the tier is backed by one or more sections, and every seat in those sections becomes sellable at the tier's price for this event. Buyers pick specific seats; tickets carry a `seat_id`.
* **General admission** — the tier is a capacity counter with no section backing. Buyers pick a quantity; tickets carry no `seat_id`. `ga_quantity` decrements a counter in `fulfillment-core`.

The `TierInventory` message in `fulfillment.proto` has these as a `oneof` on purpose — a tier is one or the other, never both, and the shape makes that a compile-time guarantee.

## Seat availability is per-event, not platform-global

Seats are platform-owned but their *availability* is event-scoped. A hold on seat `phoenix_A12` for event X is independent of a hold on seat `phoenix_A12` for event Y. The `seat_holds` and `seat_assignments` rows in `fulfillment-core` are keyed by `(event_id, seat_id)` and are tenant-scoped transitively through `event_id`.

## Buyers are platform-global

A buyer is a person who buys tickets. Buyers live in a `buyers` table on `identity-core` with no `tenant_id`. The same buyer can hold tickets from multiple organizers, and the support team for one organizer should not be able to see another organizer's tickets for the same buyer. RLS on tickets and orders enforces that; RLS on the `buyers` table does not, because every tenant legitimately needs to resolve buyer ids it holds tickets for.

The alternative — a buyer per tenant — produces a worse experience (the buyer has to re-register to attend a second organizer's event) and worse data (multiple "copies" of the same person that diverge over time). We chose the tradeoff that matches how real ticketing platforms work.

## Summary table

| Entity | Owner | Scope | Tenant-scoped? |
|---|---|---|---|
| Venue | Platform | Global | No |
| Section | Venue | Venue-global | No |
| Seat | Venue | Venue-global, immutable | No |
| Event | Organizer | Per-tenant | Yes |
| Tier | Organizer | Per-event (therefore per-tenant) | Yes |
| `event_tier_sections` | Organizer | Per-event | Yes |
| Hold | Organizer | Per-event | Yes (via event) |
| Ticket | Organizer | Per-order | Yes (via order/event) |
| Order | Organizer | Per-tenant | Yes |
| Tenant | Platform | Platform | — |
| User | Platform | Global identity; tenant access via Membership | No |
| Membership | Tenant | Per-tenant | Yes |
| Buyer | Platform | Global | No |
