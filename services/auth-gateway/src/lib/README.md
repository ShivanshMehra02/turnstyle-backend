# `src/lib/`

Notably absent: `rls.js`. auth-gateway is the platform's only RLS-free
service. Tenant isolation is enforced one layer down (identity-core +
memberships), not here. If you find yourself reaching for an `rls.js`
helper in this directory, you are in the wrong service — see
`docs/context/05-auth-identity-seam.md`.
