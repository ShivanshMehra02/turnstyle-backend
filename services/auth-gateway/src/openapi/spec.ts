const SignInBody = {
  type: 'object',
  required: ['email', 'password', 'kind'],
  properties: {
    email: { type: 'string', format: 'email' },
    password: { type: 'string', minLength: 1 },
    kind: { type: 'string', enum: ['staff', 'buyer'] },
    device_label: { type: 'string', maxLength: 255 },
    user_agent: { type: 'string', maxLength: 1024 },
    ip: { type: 'string', maxLength: 64 },
  },
} as const;

const LegacyTokenResponse = {
  type: 'object',
  properties: {
    access_token: { type: 'string' },
    refresh_token: { type: 'string' },
    expires_in: { type: 'integer', description: 'Seconds until access token expires' },
    refresh_expires_in: { type: 'integer' },
    token_type: { type: 'string', enum: ['Bearer'] },
  },
} as const;

const SessionBody = {
  type: 'object',
  required: ['kind', 'email', 'password'],
  properties: {
    kind: { type: 'string', enum: ['staff', 'buyer'] },
    email: { type: 'string', format: 'email' },
    password: { type: 'string', minLength: 1 },
    deviceLabel: { type: 'string', maxLength: 255 },
    userAgent: { type: 'string', maxLength: 1024 },
  },
} as const;

const SessionResponse = {
  type: 'object',
  properties: {
    accessToken: { type: 'string' },
    refreshToken: { type: 'string' },
    expiresIn: { type: 'integer' },
    refreshExpiresIn: { type: 'integer' },
    tokenType: { type: 'string', enum: ['Bearer'] },
    sub: { type: 'string', format: 'uuid' },
  },
} as const;

const RefreshTokenBody = {
  type: 'object',
  required: ['refresh_token'],
  properties: {
    refresh_token: { type: 'string', minLength: 1 },
  },
} as const;

const RefreshTokenBodyCamel = {
  type: 'object',
  required: ['refreshToken'],
  properties: {
    refreshToken: { type: 'string', minLength: 1 },
  },
} as const;

const ErrorResponse = {
  type: 'object',
  properties: {
    error: { type: 'string' },
    message: { type: 'string' },
  },
} as const;

export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Turnstyle Auth Gateway',
      version: '1.0.0',
      description:
        'Authentication service. Issues JWTs, manages sessions, and handles password flows. Rate-limited on credential-guessing endpoints.',
    },
    servers: [{ url: 'http://localhost:3000' }],
    paths: {
      '/auth/sign-in': {
        post: {
          operationId: 'legacySignIn',
          tags: ['Legacy Auth'],
          summary: 'Sign in (legacy snake_case)',
          description: 'Cognito-compatible sign-in. Rate-limited: 10 req/min.',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: SignInBody } },
          },
          responses: {
            '200': {
              description: 'Sign-in successful',
              content: { 'application/json': { schema: LegacyTokenResponse } },
            },
            '401': {
              description: 'Invalid credentials or account locked',
              content: { 'application/json': { schema: ErrorResponse } },
            },
          },
        },
      },
      '/auth/refresh': {
        post: {
          operationId: 'legacyRefresh',
          tags: ['Legacy Auth'],
          summary: 'Refresh token (legacy)',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: RefreshTokenBody } },
          },
          responses: {
            '200': {
              description: 'New token pair',
              content: { 'application/json': { schema: LegacyTokenResponse } },
            },
            '401': {
              description: 'Invalid or expired refresh token',
              content: { 'application/json': { schema: ErrorResponse } },
            },
          },
        },
      },
      '/auth/sign-out': {
        post: {
          operationId: 'legacySignOut',
          tags: ['Legacy Auth'],
          summary: 'Sign out (legacy)',
          description: 'Revokes the session. Idempotent: 204 whether the session exists or not.',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: RefreshTokenBody } },
          },
          responses: {
            '204': { description: 'Signed out (or already revoked)' },
          },
        },
      },
      '/auth/password/reset/request': {
        post: {
          operationId: 'requestPasswordReset',
          tags: ['Password Reset'],
          summary: 'Request a password reset email',
          description:
            'Always returns 204 regardless of whether the email exists (enumeration hardening). Rate-limited: 5 req/min.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email'],
                  properties: { email: { type: 'string', format: 'email' } },
                },
              },
            },
          },
          responses: {
            '204': { description: 'Request accepted (no enumeration)' },
          },
        },
      },
      '/auth/password/reset/confirm': {
        post: {
          operationId: 'confirmPasswordReset',
          tags: ['Password Reset'],
          summary: 'Confirm password reset with token',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['reset_token', 'new_password'],
                  properties: {
                    reset_token: { type: 'string', minLength: 1 },
                    new_password: { type: 'string', minLength: 8 },
                  },
                },
              },
            },
          },
          responses: {
            '204': { description: 'Password reset successful. All sessions revoked.' },
            '400': {
              description: 'Invalid or expired reset token',
              content: { 'application/json': { schema: ErrorResponse } },
            },
          },
        },
      },
      '/v1/sessions': {
        post: {
          operationId: 'createSession',
          tags: ['Sessions (v1)'],
          summary: 'Sign in (REST-style camelCase)',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: SessionBody } },
          },
          responses: {
            '200': {
              description: 'Session created',
              content: { 'application/json': { schema: SessionResponse } },
            },
            '401': {
              description: 'Invalid credentials or account locked',
              content: { 'application/json': { schema: ErrorResponse } },
            },
          },
        },
        delete: {
          operationId: 'deleteSession',
          tags: ['Sessions (v1)'],
          summary: 'Sign out (REST-style)',
          description: 'Idempotent: 204 whether the session exists or not.',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: RefreshTokenBodyCamel } },
          },
          responses: {
            '204': { description: 'Signed out' },
          },
        },
      },
      '/v1/sessions/refresh': {
        post: {
          operationId: 'refreshSession',
          tags: ['Sessions (v1)'],
          summary: 'Refresh session (REST-style)',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: RefreshTokenBodyCamel } },
          },
          responses: {
            '200': {
              description: 'New token pair',
              content: { 'application/json': { schema: SessionResponse } },
            },
            '401': {
              description: 'Invalid or expired refresh token',
              content: { 'application/json': { schema: ErrorResponse } },
            },
          },
        },
      },
      '/v1/passwords/reset': {
        post: {
          operationId: 'changePassword',
          tags: ['Passwords (v1)'],
          summary: 'Change password (requires current password)',
          description:
            'Used by the staff invite flow. The temp password becomes the current password being exchanged. Returns 204. All existing sessions are revoked.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'currentPassword', 'newPassword'],
                  properties: {
                    email: { type: 'string', format: 'email' },
                    currentPassword: { type: 'string', minLength: 1 },
                    newPassword: { type: 'string', minLength: 8 },
                  },
                },
              },
            },
          },
          responses: {
            '204': { description: 'Password changed. All sessions revoked.' },
            '401': {
              description: 'Wrong current password or account locked',
              content: { 'application/json': { schema: ErrorResponse } },
            },
          },
        },
      },
      '/.well-known/jwks.json': {
        get: {
          operationId: 'getJwks',
          tags: ['Public Keys'],
          summary: 'JSON Web Key Set',
          description:
            'Returns the public key set used to verify JWT signatures. No authentication required.',
          responses: {
            '200': {
              description: 'JWKS document',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      keys: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            kty: { type: 'string' },
                            kid: { type: 'string' },
                            use: { type: 'string' },
                            alg: { type: 'string' },
                            n: { type: 'string' },
                            e: { type: 'string' },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'JWT issued by this service',
        },
      },
    },
  };
}
