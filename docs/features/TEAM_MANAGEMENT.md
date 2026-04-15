# Backend Feature Spec: Team Management REST Endpoints

**Status**: Required — blocks organizer team management page.

**Owner service**: identity-core

## Problem

Identity-core has gRPC methods for `AddMembership` and `RevokeMembership`, but no REST endpoints for organizers to manage their team from the frontend. The frontend needs REST endpoints for listing members, inviting staff, updating roles, and removing members.

## Endpoints

### `GET /v1/tenants/:tenantId/members`

List all memberships for a tenant.

**Auth**: JWT required. Caller must have `admin` or `owner` role on this tenant.

**Response** `200`:
```json
{
  "data": [
    {
      "membership_id": "uuid",
      "user": {
        "user_id": "uuid",
        "email": "alice@example.com",
        "display_name": "Alice Chen"
      },
      "roles": ["owner"],
      "version": 1,
      "created_at": "2026-01-15T10:00:00Z"
    },
    {
      "membership_id": "uuid",
      "user": {
        "user_id": "uuid",
        "email": "bob@example.com",
        "display_name": "Bob Patel"
      },
      "roles": ["support_agent", "box_office"],
      "version": 1,
      "created_at": "2026-03-01T09:00:00Z"
    }
  ]
}
```

---

### `POST /v1/tenants/:tenantId/invite`

Invite a new team member. Creates user (if not exists) + membership + credential row on auth-gateway.

**Auth**: JWT required. Caller must have `admin` or `owner` role.

**Headers**: `Idempotency-Key` (required).

**Request body**:
```json
{
  "email": "charlie@example.com",
  "display_name": "Charlie Kumar",
  "roles": ["support_agent"]
}
```

**Flow**:
1. Upsert user on identity-core (by email)
2. Create membership for this tenant with the specified roles
3. Call auth-gateway `POST /internal/admin/users` (HMAC-authenticated) to create credential row
4. Trigger state-sync push (SyncUser + SyncMembership to downstream services)
5. Optionally: enqueue welcome email with password-reset link

**Response** `201`:
```json
{
  "membership_id": "uuid",
  "user": {
    "user_id": "uuid",
    "email": "charlie@example.com",
    "display_name": "Charlie Kumar"
  },
  "roles": ["support_agent"],
  "version": 1,
  "created_at": "..."
}
```

**Error cases**:
- User already has a membership on this tenant → `409 ALREADY_EXISTS`
- Invalid role slug → `400 INVALID_ARGUMENT`

---

### `PUT /v1/tenants/:tenantId/members/:membershipId/roles`

Update roles for an existing membership.

**Auth**: JWT required. Caller must have `admin` or `owner` role. Cannot demote themselves from `owner` if they're the last owner.

**Headers**: `Idempotency-Key` (required).

**Request body**:
```json
{
  "roles": ["admin", "box_office"],
  "expected_version": 1
}
```

**Validation**:
- At least one role required
- Valid role slugs: `owner`, `admin`, `support_agent`, `box_office`
- Cannot remove `owner` from the last owner membership on the tenant

**Side effect**: SyncMembership to downstream services.

**Response** `200`: updated membership object with incremented version.

---

### `DELETE /v1/tenants/:tenantId/members/:membershipId`

Remove a team member.

**Auth**: JWT required. Caller must have `admin` or `owner` role. Cannot remove themselves. Cannot remove the last `owner`.

**Side effect**: RevokeMembership gRPC (which already exists) + SyncMembership with `revoked: true` to downstream services.

**Response** `204`.

---

## Tests

- List members returns all memberships for tenant
- List members RLS: tenant A admin can't see tenant B's members
- Invite creates user + membership + auth credential
- Invite is idempotent on idempotency key
- Invite fails if user already a member
- Role update with optimistic concurrency (version conflict returns 409)
- Cannot remove last owner
- Cannot demote self from owner if last owner
- Delete triggers SyncMembership with revoked flag
