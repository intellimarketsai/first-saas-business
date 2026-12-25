# Part 20 — Phase 1 audit and implementation

**Branch:** `feat/part-20-hono-workers-phase-1`  
**Scope:** Parallel Hono Worker; Fastify remains the existing API and rollback target.  
**No production traffic is switched by this change.**

## 1. Baseline audit

The merged baseline is commit `037b3e4488d001e630ed25f2a9c511efb9e8ca54` (PR #8 merge). The existing API is a Fastify 5 application with its route registration concentrated in `apps/api/src/app.ts` (about 101 KB). A source scan identified 84 HTTP route declarations across health/readiness, auth, business/store, catalogue, inventory, sales/POS, purchasing, operations, finance, reports, AI, team, SaaS billing and integrations.

The API workspace currently uses:
- Fastify 5 and `@fastify/cors` for the Node HTTP runtime.
- `@libsql/client` with `drizzle-orm/libsql` for Turso/libSQL.
- `@supabase/supabase-js` for Supabase Auth and Admin operations.
- `dotenv/config`, `process.env`, Node process startup and signal handlers in the Node entrypoint.
- A process-local in-memory rate limiter.
- Node `node:crypto` imports in business, inventory, subscription and other service modules.

The Worker entrypoint intentionally does not import the Fastify app, Node server entrypoint, dotenv loader or Fastify CORS plugin.

## 2. Compatibility findings

### Turso/libSQL — known adapter change

The existing `apps/api/src/db/client.ts` imports `createClient` from `@libsql/client`. Cloudflare's current Turso integration guidance explicitly requires importing `createClient` from `@libsql/client/web` in Workers; the Node default entrypoint is not the Worker transport. Phase 1's Worker database adapter uses the web entrypoint and retains the existing Drizzle schema and service functions.

The Worker adapter does not run the Node database startup PRAGMA. The real Turso HTTP connection, query behaviour, Drizzle result mapping, and any transaction-heavy flows still require a disposable Turso integration test. POS writes are not exposed in this phase.

### Supabase Auth — compatible approach, runtime validation still required

The existing verifier calls `supabase.auth.getUser(accessToken)`, which asks the Supabase Auth server to validate the supplied token and return the canonical user. Phase 1 preserves that behaviour with `persistSession`, `autoRefreshToken`, and URL session detection disabled. It checks the verified-email timestamp before granting access.

This avoids trusting decoded, unsigned JWT claims. It does introduce an Auth network round trip for each request. Supabase documents `getClaims(jwt)` as a JWKS-backed alternative for asymmetric signing keys; changing to it is deferred until the project's signing-key mode and the installed SDK version are confirmed. Supabase Admin invitation operations are not part of Phase 1.

### Node crypto and `nodejs_compat`

The business and inventory services imported by the Worker use `node:crypto` for UUID generation. The Wrangler config explicitly records `nodejs_compat`. Because the configured compatibility date (2026-12-25) is later than 2026-08-04, Cloudflare already enables Node.js compatibility by default and treats the explicit flag as redundant; it is retained to make the runtime dependency visible. Cloudflare documents Node crypto as supported. The Wrangler/workerd smoke test also passes.

### Other runtime boundaries

- `dotenv/config`, Fastify, `@fastify/cors`, Node HTTP listen/close, process signal handlers and the existing process-local rate limiter remain in the Fastify entrypoint and are not imported by the Worker.
- Worker settings are typed bindings. Turso auth token and Supabase secrets are not placed in Wrangler's committed vars.
- Supabase service-role Admin operations, Razorpay raw-body webhook verification, and all write/POS endpoints remain out of scope.
- A per-isolate in-memory limiter is not a distributed abuse-control mechanism. Cloudflare WAF/rate limiting or a shared limiter must be configured before public traffic is switched.

## 3. Phase 1 Worker routes

The Worker implements these read-oriented endpoints using existing service-layer functions:

- `GET /health` and `GET /ready`.
- `GET /auth/me` and `GET /businesses`.
- `GET /businesses/:businessId/stores` and `GET /businesses/:businessId/stores/manage`.
- `GET /business-context`.
- `GET /products` and `GET /product-categories`.
- `GET /inventory/balances`, `GET /inventory/low-stock`, and `GET /inventory/movements`.
- `GET /reports/business-intelligence` and `GET /reports/daily-summary`.

The existing domain services continue to enforce product, inventory, stores and reports permissions. Business membership, selected-store access and business-scoped filters are resolved server-side; client-supplied business/store headers are selectors, not authorization proof.

The existing identity synchronisation may update the local user row and accept pending invitations. Existing subscription lifecycle checks may also update expired/trial/past-due states. Those are pre-existing Fastify semantics retained for parity; the migrated business read/report handlers do not add POS, stock, accounting or other business writes.

All non-GET methods return 501 in this Worker Phase 1. Fastify remains unchanged and continues to serve existing production routes.

## 4. CORS and security

CORS reflects only exact origins in the `WEB_ORIGINS` Worker binding. The committed Wrangler default is localhost for development only. Before staging/production, configure the actual frontend origin(s); no production frontend hostname was assumed.

The Worker adds request IDs, no-store caching, nosniff, frame denial, referrer and permissions policies, and production HSTS. Credentials are not enabled in CORS. The existing Fastify in-memory rate limiter has not been copied; shared edge rate controls are a pre-cutover requirement.

## 5. Local verification

From `apps/api`:
- Copy `.dev.vars.example` to `.dev.vars` and populate non-production Turso and Supabase credentials.
- `pnpm worker:dev` starts Wrangler's local workerd runtime.
- `pnpm worker:dry-run` bundles the Worker without deploying.
- `pnpm worker:smoke` checks health, unauthenticated access rejection, and fail-closed readiness using workerd.
- Root `pnpm typecheck`, `pnpm build`, and API tests remain required.

The smoke test does not claim a live Supabase or Turso connection; those require valid disposable staging credentials and dedicated integration tests.

## 6. Phase 1 exit gates / blockers

- [x] Typecheck, build and existing API/database tests pass (GitHub Actions CI).
- [x] Wrangler dry-run and workerd smoke test pass in CI.
- [ ] Test with a disposable Turso database and validate Worker HTTP driver + Drizzle reads.
- [ ] Test a valid, expired, forged and unverified Supabase token against a staging Supabase project.
- [ ] Test cross-business and selected-store access denials against fixtures.
- [ ] Configure exact frontend CORS origins and shared rate controls before staging traffic.
- [x] Keep Fastify as the production API and rollback target.

No production deployment, traffic cutover, POS write migration, Razorpay webhook migration, or production secret configuration is performed in Phase 1.
