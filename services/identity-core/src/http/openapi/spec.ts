const ErrorResponse = {
  type: 'object',
  properties: {
    error: { type: 'string' },
    message: { type: 'string' },
  },
} as const;

const VenueLayoutSchema = {
  type: 'object',
  nullable: true,
  properties: {
    viewbox_width: { type: 'number' },
    viewbox_height: { type: 'number' },
    stage: {
      type: 'object',
      nullable: true,
      properties: {
        x: { type: 'number' },
        y: { type: 'number' },
        width: { type: 'number' },
        height: { type: 'number' },
        label: { type: 'string' },
      },
    },
    background_color: { type: 'string' },
    label_color: { type: 'string' },
  },
} as const;

const SectionLayoutSchema = {
  type: 'object',
  nullable: true,
  properties: {
    x: { type: 'number' },
    y: { type: 'number' },
    width: { type: 'number' },
    height: { type: 'number' },
    rotation: { type: 'number' },
    rows: { type: 'integer' },
    seats_per_row: { type: 'integer' },
    row_curve: { type: 'number' },
    row_spacing: { type: 'number' },
    seat_spacing: { type: 'number' },
    seat_radius: { type: 'number' },
    label_position: { type: 'string', enum: ['top', 'center', 'bottom'] },
    fill_color: { type: 'string' },
    stroke_color: { type: 'string' },
  },
} as const;

const VenueResponse = {
  type: 'object',
  properties: {
    venue_id: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    slug: { type: 'string' },
    city: { type: 'string' },
    country: { type: 'string' },
    timezone: { type: 'string' },
    owner_type: { type: 'string', enum: ['platform', 'organizer'] },
    tenant_id: { type: 'string', format: 'uuid', nullable: true },
    layout: VenueLayoutSchema,
    version: { type: 'integer' },
    section_count: { type: 'integer' },
    total_seat_count: { type: 'integer' },
    created_at: { type: 'string', format: 'date-time' },
    updated_at: { type: 'string', format: 'date-time' },
  },
} as const;

const SectionResponse = {
  type: 'object',
  properties: {
    section_id: { type: 'string', format: 'uuid' },
    venue_id: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    kind: { type: 'string', enum: ['reserved', 'ga'] },
    capacity: { type: 'integer', nullable: true },
    layout: SectionLayoutSchema,
    seat_count: { type: 'integer' },
    version: { type: 'integer' },
    created_at: { type: 'string', format: 'date-time' },
  },
} as const;

const SeatResponse = {
  type: 'object',
  properties: {
    seat_id: { type: 'string', format: 'uuid' },
    section_id: { type: 'string', format: 'uuid' },
    label: { type: 'string' },
    row: { type: 'string' },
    number: { type: 'integer' },
    position: {
      type: 'object',
      nullable: true,
      properties: { x: { type: 'number' }, y: { type: 'number' } },
    },
    created_at: { type: 'string', format: 'date-time' },
  },
} as const;

const MemberResponse = {
  type: 'object',
  properties: {
    membership_id: { type: 'string', format: 'uuid' },
    user: {
      type: 'object',
      properties: {
        user_id: { type: 'string', format: 'uuid' },
        email: { type: 'string', format: 'email' },
        display_name: { type: 'string' },
      },
    },
    roles: { type: 'array', items: { type: 'string' } },
    version: { type: 'integer' },
    created_at: { type: 'string', format: 'date-time' },
  },
} as const;

const MembershipDTO = {
  type: 'object',
  properties: {
    membership_id: { type: 'string', format: 'uuid' },
    tenant_id: { type: 'string', format: 'uuid' },
    user_id: { type: 'string', format: 'uuid' },
    roles: { type: 'array', items: { type: 'string' } },
    version: { type: 'integer' },
    revoked: { type: 'boolean' },
  },
} as const;

const TenantResponse = {
  type: 'object',
  properties: {
    tenant_id: { type: 'string', format: 'uuid' },
    id: { type: 'string', format: 'uuid', description: 'Alias for tenant_id' },
    name: { type: 'string' },
    slug: { type: 'string' },
    status: { type: 'string', enum: ['pending', 'active', 'suspended'] },
    version: { type: 'integer' },
    created_at: { type: 'string', format: 'date-time' },
    updated_at: { type: 'string', format: 'date-time' },
  },
} as const;

const BuyerResponse = {
  type: 'object',
  properties: {
    buyer_id: { type: 'string', format: 'uuid' },
    email: { type: 'string', format: 'email' },
    display_name: { type: 'string' },
    version: { type: 'integer' },
    created_at: { type: 'string', format: 'date-time' },
  },
} as const;

const PaginatedTenantList = {
  type: 'object',
  properties: {
    data: { type: 'array', items: TenantResponse },
    pagination: {
      type: 'object',
      properties: { next_cursor: { type: 'string', nullable: true } },
    },
  },
} as const;

const MeUserResponse = {
  type: 'object',
  properties: {
    user: {
      type: 'object',
      properties: {
        user_id: { type: 'string' },
        email: { type: 'string' },
        display_name: { type: 'string' },
        kind: { type: 'string', enum: ['staff', 'buyer'] },
        role: {
          type: 'string',
          nullable: true,
          description: 'Present for staff tokens. Omitted for buyer tokens.',
        },
        groups: { type: 'array', items: { type: 'string' } },
      },
    },
    memberships: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          tenant_id: { type: 'string', format: 'uuid' },
          tenant_name: { type: 'string' },
          role: { type: 'string' },
        },
      },
    },
  },
} as const;

export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Turnstyle Identity Core',
      version: '1.0.0',
      description:
        'Identity management service. Handles tenant creation, staff invites, buyer sign-up, and user profile lookups. HTTP layer is a thin adapter over gRPC domain services.',
    },
    servers: [{ url: 'http://localhost:3003' }],
    paths: {
      '/v1/tenants': {
        post: {
          operationId: 'createTenant',
          tags: ['Tenants'],
          summary: 'Create a tenant (with optional owner provisioning)',
          description:
            'Platform-admin or bootstrap endpoint. When `owner_email` is supplied an admin-role staff user is provisioned for that email with `force_password_reset` credentials — the owner sets their own password via the forgot-password flow. This is equivalent to the organizer self-registration flow minus the caller-chosen-password step. Returns the tenant fields directly (no wrapper object).',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name'],
                  properties: {
                    tenantId: {
                      type: 'string',
                      format: 'uuid',
                      description: 'Optional pre-specified ID for bootstrap / e2e.',
                    },
                    name: { type: 'string' },
                    slug: {
                      type: 'string',
                      description: 'URL-safe slug. Derived from name if omitted.',
                    },
                    owner_email: {
                      type: 'string',
                      format: 'email',
                      description:
                        'When supplied, an admin-role staff user is provisioned for this email. The user is created with force_password_reset credentials.',
                    },
                    owner_display_name: {
                      type: 'string',
                      description:
                        'Display name for the owner. Defaults to the local part of owner_email if omitted.',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Tenant created — fields are returned directly (no { tenant: } wrapper)',
              content: {
                'application/json': {
                  schema: {
                    allOf: [
                      TenantResponse,
                      {
                        type: 'object',
                        properties: {
                          owner_user_id: {
                            type: 'string',
                            format: 'uuid',
                            nullable: true,
                            description:
                              'User ID of the provisioned owner; null when owner_email was not supplied.',
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
            '200': {
              description: 'Idempotent replay — tenant already exists',
              content: {
                'application/json': {
                  schema: {
                    allOf: [
                      TenantResponse,
                      {
                        type: 'object',
                        properties: {
                          owner_user_id: {
                            type: 'string',
                            format: 'uuid',
                            nullable: true,
                          },
                        },
                      },
                    ],
                  },
                },
              },
            },
          },
          security: [{ bearerAuth: [] }],
        },
        get: {
          operationId: 'listMyTenants',
          tags: ['Tenants'],
          summary: 'List tenants for the current staff user',
          description:
            'Returns tenants where the caller has a live (non-revoked) membership. Buyer tokens get 403.',
          responses: {
            '200': {
              description: 'Paginated list of tenants',
              content: {
                'application/json': {
                  schema: PaginatedTenantList,
                },
              },
            },
            '403': {
              description: 'Buyer tokens are not allowed',
              content: { 'application/json': { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/internal/admin/tenants': {
        get: {
          operationId: 'listAllTenants',
          tags: ['Admin'],
          summary: 'List all tenants (platform admin only)',
          description:
            'Returns all tenants. Buyer tokens get 403. Rejects non-admin staff.',
          responses: {
            '200': {
              description: 'Paginated list of all tenants',
              content: {
                'application/json': {
                  schema: PaginatedTenantList,
                },
              },
            },
            '403': {
              description: 'Insufficient privileges',
              content: { 'application/json': { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/internal/admin/tenants/{tenantId}/status': {
        patch: {
          operationId: 'updateTenantStatus',
          tags: ['Admin'],
          summary: 'Update tenant status (platform admin only)',
          description:
            'Transitions tenant status (e.g. pending → active, active → suspended). Does not require expected_version — last-write-wins for admin overrides.',
          parameters: [
            { name: 'tenantId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['status'],
                  properties: {
                    status: { type: 'string', enum: ['pending', 'active', 'suspended'] },
                    reason: { type: 'string', description: 'Optional reason for audit trail.' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Updated tenant',
              content: { 'application/json': { schema: TenantResponse } },
            },
            '404': {
              description: 'Tenant not found',
              content: { 'application/json': { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/tenants/{tenantId}/staff': {
        post: {
          operationId: 'inviteStaff',
          tags: ['Staff'],
          summary: 'Invite a staff member to a tenant',
          description:
            'Creates a staff user under the specified tenant, provisions auth-gateway credentials, and returns a temporary password. Idempotent on tenant + email.',
          parameters: [
            {
              name: 'tenantId',
              in: 'path',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email'],
                  properties: {
                    email: { type: 'string', format: 'email' },
                    role: {
                      type: 'string',
                      enum: ['admin', 'owner', 'agent', 'staff', 'viewer'],
                      default: 'agent',
                      description:
                        "Accepts both internal roles (admin, agent, viewer) and e2e shorthands (staff → agent, owner → admin).",
                    },
                    display_name: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Staff user created',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      userId: { type: 'string', format: 'uuid' },
                      tempPassword: {
                        type: 'string',
                        description: 'Temporary password. Must be changed via /v1/passwords/reset.',
                      },
                      replayed: { type: 'boolean' },
                    },
                  },
                },
              },
            },
            '200': {
              description: 'Idempotent replay',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      userId: { type: 'string', format: 'uuid' },
                      tempPassword: { type: 'string' },
                      replayed: { type: 'boolean' },
                    },
                  },
                },
              },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/buyers': {
        post: {
          operationId: 'signUpBuyer',
          tags: ['Buyers'],
          summary: 'Public buyer sign-up',
          description:
            'Creates a buyer and provisions auth-gateway credentials. No tenant scope — runs under the owner pool. Idempotent on email.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password'],
                  properties: {
                    email: { type: 'string', format: 'email' },
                    password: { type: 'string', minLength: 8 },
                    display_name: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Buyer created',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      buyerId: { type: 'string', format: 'uuid' },
                      email: { type: 'string' },
                      replayed: { type: 'boolean' },
                    },
                  },
                },
              },
            },
            '200': {
              description: 'Idempotent replay — buyer already exists',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      buyerId: { type: 'string', format: 'uuid' },
                      email: { type: 'string' },
                      replayed: { type: 'boolean' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/buyers/{buyerId}': {
        get: {
          operationId: 'getBuyer',
          tags: ['Buyers'],
          summary: 'Get buyer by ID',
          parameters: [
            { name: 'buyerId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'Buyer details',
              content: { 'application/json': { schema: BuyerResponse } },
            },
            '404': {
              description: 'Buyer not found',
              content: { 'application/json': { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/organizers/register': {
        post: {
          operationId: 'registerOrganizer',
          tags: ['Organizers'],
          summary: 'Organizer self-service registration',
          description:
            'Public endpoint. Creates a tenant and an admin staff user in one shot. The caller becomes the first owner. Idempotent on email.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password', 'org_name'],
                  properties: {
                    email: { type: 'string', format: 'email' },
                    password: { type: 'string', minLength: 8 },
                    display_name: { type: 'string' },
                    org_name: { type: 'string', description: 'Name for the new tenant/organization.' },
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Organizer and tenant created',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      tenantId: { type: 'string', format: 'uuid' },
                      userId: { type: 'string', format: 'uuid' },
                      email: { type: 'string', format: 'email' },
                      replayed: { type: 'boolean' },
                    },
                  },
                },
              },
            },
            '200': {
              description: 'Idempotent replay',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      tenantId: { type: 'string', format: 'uuid' },
                      userId: { type: 'string', format: 'uuid' },
                      email: { type: 'string', format: 'email' },
                      replayed: { type: 'boolean' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/venues': {
        get: {
          operationId: 'listVenues',
          tags: ['Venues'],
          summary: 'List venues visible to the caller',
          parameters: [
            { name: 'owner_type', in: 'query', schema: { type: 'string', enum: ['platform', 'organizer', 'all'] } },
            { name: 'tenant_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
            { name: 'cursor', in: 'query', schema: { type: 'string' } },
          ],
          responses: {
            '200': {
              description: 'Paginated venue list',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      data: { type: 'array', items: VenueResponse },
                      pagination: {
                        type: 'object',
                        properties: { next_cursor: { type: 'string', nullable: true } },
                      },
                    },
                  },
                },
              },
            },
          },
          security: [{ bearerAuth: [] }],
        },
        post: {
          operationId: 'createVenue',
          tags: ['Venues'],
          summary: 'Create a venue',
          description: 'Platform venues require admin role. Organizer venues require X-Tenant-Id header.',
          parameters: [
            { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } },
            { name: 'X-Tenant-Id', in: 'header', schema: { type: 'string', format: 'uuid' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name', 'city', 'country', 'timezone'],
                  properties: {
                    name: { type: 'string' },
                    city: { type: 'string' },
                    country: { type: 'string' },
                    timezone: { type: 'string' },
                    owner_type: { type: 'string', enum: ['platform', 'organizer'], default: 'organizer' },
                    layout: VenueLayoutSchema,
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Venue created', content: { 'application/json': { schema: VenueResponse } } },
            '200': { description: 'Idempotent replay', content: { 'application/json': { schema: VenueResponse } } },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/venues/{venueId}': {
        get: {
          operationId: 'getVenue',
          tags: ['Venues'],
          summary: 'Get venue detail',
          parameters: [{ name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': { description: 'Venue detail', content: { 'application/json': { schema: VenueResponse } } },
            '404': { description: 'Not found', content: { 'application/json': { schema: ErrorResponse } } },
          },
          security: [{ bearerAuth: [] }],
        },
        put: {
          operationId: 'updateVenue',
          tags: ['Venues'],
          summary: 'Update venue metadata and/or layout',
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['expected_version'],
                  properties: {
                    name: { type: 'string' },
                    city: { type: 'string' },
                    country: { type: 'string' },
                    timezone: { type: 'string' },
                    layout: VenueLayoutSchema,
                    expected_version: { type: 'integer' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Venue updated', content: { 'application/json': { schema: VenueResponse } } },
            '409': { description: 'Version conflict', content: { 'application/json': { schema: ErrorResponse } } },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/venues/{venueId}/sections': {
        get: {
          operationId: 'listSections',
          tags: ['Venues'],
          summary: 'List sections for a venue',
          parameters: [{ name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
          responses: {
            '200': {
              description: 'Section list',
              content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array', items: SectionResponse } } } } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
        post: {
          operationId: 'createSection',
          tags: ['Venues'],
          summary: 'Create a section within a venue',
          description: 'Reserved sections auto-generate seat records based on layout grid params.',
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name', 'kind'],
                  properties: {
                    name: { type: 'string' },
                    kind: { type: 'string', enum: ['reserved', 'ga'] },
                    capacity: { type: 'integer' },
                    layout: SectionLayoutSchema,
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Section created', content: { 'application/json': { schema: SectionResponse } } },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/venues/{venueId}/sections/{sectionId}': {
        put: {
          operationId: 'updateSection',
          tags: ['Venues'],
          summary: 'Update section metadata or layout',
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'sectionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['expected_version'],
                  properties: {
                    name: { type: 'string' },
                    layout: SectionLayoutSchema,
                    expected_version: { type: 'integer' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Section updated', content: { 'application/json': { schema: SectionResponse } } },
            '409': { description: 'Version conflict or section in use', content: { 'application/json': { schema: ErrorResponse } } },
          },
          security: [{ bearerAuth: [] }],
        },
        delete: {
          operationId: 'deleteSection',
          tags: ['Venues'],
          summary: 'Delete a section and its seats',
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'sectionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '204': { description: 'Section deleted' },
            '409': { description: 'Section in use by events', content: { 'application/json': { schema: ErrorResponse } } },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/venues/{venueId}/sections/{sectionId}/seats': {
        get: {
          operationId: 'listSeats',
          tags: ['Venues'],
          summary: 'List seats in a section',
          parameters: [
            { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'sectionId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'Seat list',
              content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array', items: SeatResponse } } } } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/tenants/{tenantId}/members': {
        get: {
          operationId: 'listMembers',
          tags: ['Team'],
          summary: 'List tenant members',
          description: 'Returns all active memberships for a tenant with user details.',
          parameters: [
            { name: 'tenantId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '200': {
              description: 'Member list',
              content: { 'application/json': { schema: { type: 'object', properties: { data: { type: 'array', items: MemberResponse } } } } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/tenants/{tenantId}/invite': {
        post: {
          operationId: 'inviteTeamMember',
          tags: ['Team'],
          summary: 'Invite a team member',
          description: 'Creates user (if not exists), membership, and auth-gateway credential. Returns the new membership.',
          parameters: [
            { name: 'tenantId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email'],
                  properties: {
                    email: { type: 'string', format: 'email' },
                    display_name: { type: 'string' },
                    roles: {
                      type: 'array',
                      items: { type: 'string', enum: ['owner', 'admin', 'support_agent', 'box_office'] },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Member invited', content: { 'application/json': { schema: MemberResponse } } },
            '200': { description: 'Idempotent replay', content: { 'application/json': { schema: MemberResponse } } },
            '409': { description: 'User already a member', content: { 'application/json': { schema: ErrorResponse } } },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/tenants/{tenantId}/members/{membershipId}/roles': {
        put: {
          operationId: 'updateMemberRoles',
          tags: ['Team'],
          summary: 'Update member roles',
          description: 'Update roles for an existing membership with optimistic concurrency. Cannot remove the last owner.',
          parameters: [
            { name: 'tenantId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'membershipId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['roles', 'expected_version'],
                  properties: {
                    roles: {
                      type: 'array',
                      items: { type: 'string', enum: ['owner', 'admin', 'support_agent', 'box_office'] },
                      minItems: 1,
                    },
                    expected_version: { type: 'integer' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Roles updated', content: { 'application/json': { schema: MembershipDTO } } },
            '409': { description: 'Version conflict or last-owner guard', content: { 'application/json': { schema: ErrorResponse } } },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/tenants/{tenantId}/members/{membershipId}': {
        delete: {
          operationId: 'removeMember',
          tags: ['Team'],
          summary: 'Remove a team member',
          description: 'Revokes the membership and cascades to auth-gateway if this was the last membership. Cannot remove self or last owner.',
          parameters: [
            { name: 'tenantId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'membershipId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            '204': { description: 'Member removed' },
            '409': { description: 'Cannot remove self or last owner', content: { 'application/json': { schema: ErrorResponse } } },
          },
          security: [{ bearerAuth: [] }],
        },
      },
      '/v1/me': {
        get: {
          operationId: 'whoAmI',
          tags: ['Profile'],
          summary: 'Get current user profile',
          description:
            'Resolves the caller via JWT sub. Staff tokens return user profile + memberships. Buyer tokens return buyer profile with empty memberships. The `role` field is present only for staff tokens.',
          responses: {
            '200': {
              description: 'User profile with memberships',
              content: { 'application/json': { schema: MeUserResponse } },
            },
            '404': {
              description: 'No user found for this token',
              content: { 'application/json': { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
        patch: {
          operationId: 'updateMe',
          tags: ['Profile'],
          summary: 'Update current user display name',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    display_name: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Updated profile',
              content: { 'application/json': { schema: MeUserResponse } },
            },
            '404': {
              description: 'No user found for this token',
              content: { 'application/json': { schema: ErrorResponse } },
            },
          },
          security: [{ bearerAuth: [] }],
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'JWT issued by auth-gateway',
        },
      },
    },
  };
}
