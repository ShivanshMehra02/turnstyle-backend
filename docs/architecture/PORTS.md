# Ports and dependencies

Authoritative table of every Turnstyle service's HTTP and gRPC ports
and which other services it depends on at boot. The compose file at
`backend/docker-compose.yml` and the `.env.example` at the backend
root must agree with this table.

| Service | HTTP | gRPC | Depends on |
|---|---|---|---|
| auth-gateway | 3000 | — | postgres |
| box-office | 3001 | 50051 | postgres, redis, identity-core, fulfillment-core, payment-gateway |
| support-core | 3002 | 50052 | postgres, redis |
| identity-core | 3003 | 50053 | postgres, redis, auth-gateway, support-core |
| fulfillment-core | 3004 | 50054 | postgres, identity-core |
| scanner-ingest | 3005 | 50055 | postgres, identity-core, fulfillment-core |
| payment-gateway | 4000 | — | postgres, redis |

## Notes

- **support-core comes up before identity-core** in the compose
  topology. The state-sync chain pushes through support-core first
  (round-1 candidate trap explained in
  `../context/03-state-sync.md`); identity-core can't complete a
  tenant bootstrap without support-core acknowledging.
- **payment-gateway has no gRPC port.** It exposes a hosted payment
  page over HTTP and emits webhooks. Box-office is the only caller.
- **auth-gateway has no gRPC port.** Identity-core hits its REST
  internal admin API via HMAC; admin-ui and the buyer SPA hit its
  public REST surface for sessions/passwords/JWKS.
- **scanner-ingest is the only Python service.** It exposes both HTTP
  (FastAPI) and gRPC (grpc.aio).
- gRPC ports are deliberately consecutive (50051 → 50055) so the
  table is easy to memorize. HTTP ports follow the same ordering
  EXCEPT payment-gateway, which uses 4000 for historical reasons
  (originally a separate vendor docker-compose).
