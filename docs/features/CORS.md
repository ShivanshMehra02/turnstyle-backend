# Backend Feature Spec: CORS Configuration

**Status**: Required — blocks all frontend API calls.

**Affected services**: auth-gateway, box-office, identity-core, support-core, scanner-ingest.

**NOT affected**: payment-gateway (frontend never calls it directly — box-office handles server-to-server).

## Problem

The frontend is a Vite SPA running on `http://localhost:5173` (dev). Backend services run on different ports (3000-3005). Without CORS headers, all cross-origin requests from the browser will be blocked.

## Configuration

Each affected service must add CORS middleware that:

### Allowed origins

```
Development:  http://localhost:5173
Production:   https://turnstyle.example.com  (or from env var CORS_ORIGIN)
```

Use the `CORS_ORIGIN` environment variable to configure per deployment. Support comma-separated list for multiple origins.

### Allowed methods

```
GET, POST, PUT, DELETE, OPTIONS
```

### Allowed headers

```
Authorization, Content-Type, X-Tenant-Id, X-Request-Id, Idempotency-Key, Accept
```

### Exposed headers

```
X-Request-Id
```

(So the frontend can read the server-assigned request ID for debugging.)

### Credentials

`Access-Control-Allow-Credentials: true` — required if auth-gateway sets httpOnly cookies for refresh tokens.

### Max age

`Access-Control-Max-Age: 86400` (24 hours) — browsers cache the preflight response.

## Implementation per stack

### Bun + Hono services (box-office, support-core)

```typescript
import { cors } from 'hono/cors';

app.use('*', cors({
  origin: env.CORS_ORIGIN.split(','),
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Authorization', 'Content-Type', 'X-Tenant-Id', 'X-Request-Id', 'Idempotency-Key', 'Accept'],
  exposeHeaders: ['X-Request-Id'],
  credentials: true,
  maxAge: 86400,
}));
```

### Node + Express services (auth-gateway, identity-core, fulfillment-core)

Note: fulfillment-core is gRPC-only for service-to-service — but if any future REST endpoints are added, include CORS.

```typescript
import cors from 'cors';

app.use(cors({
  origin: env.CORS_ORIGIN.split(','),
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type', 'X-Tenant-Id', 'X-Request-Id', 'Idempotency-Key', 'Accept'],
  exposedHeaders: ['X-Request-Id'],
  credentials: true,
  maxAge: 86400,
}));
```

### Python + FastAPI (scanner-ingest)

```python
from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=env.CORS_ORIGIN.split(","),
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Tenant-Id", "X-Request-Id", "Idempotency-Key", "Accept"],
    expose_headers=["X-Request-Id"],
    allow_credentials=True,
    max_age=86400,
)
```

## Environment variable

Add to each service's `.env.example`:

```
CORS_ORIGIN=http://localhost:5173
```

## Middleware ordering

CORS middleware must be mounted **before** auth middleware and **before** any route handlers. It must handle `OPTIONS` preflight requests and return immediately without hitting auth.

## Tests

- Preflight OPTIONS request returns correct headers
- Cross-origin GET with Authorization header succeeds
- Request from unlisted origin is rejected
- X-Request-Id is exposed in response headers
