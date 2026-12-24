# Part 20 — Fastify to Hono on Cloudflare Workers: Migration Plan

**Status:** Architecture and migration plan only. The API has not yet been ported or deployed to Cloudflare Workers.

## 1. Decision and non-goals

- Target runtime: Cloudflare Workers.
- HTTP framework: Hono.
- Preserve TypeScript business services, Drizzle schema, Turso/libSQL operational database, Supabase Auth and tenant/store permission model.
- Keep Fastify/Node available during migration and as rollback until Worker acceptance.
- Do not migrate the source-of-truth database to D1.
- Do not introduce dual writes, another operational database or microservices.
- Part 19 Phase 1 remains Cash plus Static QR/manual payment-method recording with optional UTR/reference. Dynamic QR and merchant APIs remain Phase 2 and are not prerequisites.

## 2. Current baseline

The API is currently a Fastify 5 application assembled in apps/api/src/app.ts, with a Node process entrypoint in apps/api/src/index.ts. The package depends on fastify, @fastify/cors, dotenv and @libsql/client. Business services are already separated into modules and use Drizzle/libSQL.

The migration must account for Fastify request/reply types, hooks, route schemas and error handlers; route metadata and request-scoped identity; cookies and raw webhook bodies; Node startup/shutdown and environment loading; Supabase token verification and Admin operations; Razorpay webhook signature verification; Turso client compatibility; per-process rate limiting; and health/readiness semantics.

## 3. Target Worker structure

Recommended initial structure:

    apps/api/
      src/
        worker.ts                 # Hono app and Cloudflare fetch entrypoint
        routes/                   # route groups by business domain
        middleware/
          auth.ts
          business-context.ts
          subscription.ts
          security.ts
        adapters/
          env.ts
          database.ts
          crypto.ts
        modules/                   # existing framework-independent business services

Do not mechanically split every route before the first Worker build. First isolate the runtime boundary and prove a thin Hono endpoint can call existing services. Extract route groups incrementally where it reduces coupling.

Illustrative Worker entrypoint (not a complete deployable API):

    import { Hono } from "hono";
    type Bindings = {
      TURSO_DATABASE_URL: string;
      TURSO_AUTH_TOKEN: string;
      SUPABASE_URL: string;
      SUPABASE_ANON_KEY: string;
      SUPABASE_SERVICE_ROLE_KEY: string;
      WEB_ORIGINS: string;
      RAZORPAY_KEY_ID?: string;
      RAZORPAY_KEY_SECRET?: string;
      RAZORPAY_WEBHOOK_SECRET?: string;
    };
    const app = new Hono<{ Bindings: Bindings }>();
    app.get("/health", (c) => c.json({ status: "ok" }));
    export default app;

Secrets must be configured as Worker secrets, not committed in Wrangler configuration or exposed to the browser.

## 4. Runtime compatibility gates

### Database
- Verify the exact @libsql/client version and Drizzle adapter under workerd; prefer its fetch/HTTP transport where supported.
- Do not assume the Node default client works in Workers.
- Test isolate-safe client lifecycle; never cache user-specific credentials or transaction state globally.
- Test transactions, batch operations, RETURNING, foreign keys, busy/timeout behaviour, idempotency and migration compatibility against a disposable Turso database.
- Preserve transaction boundaries for checkout, stock movements, returns, purchase receipts, journals and subscription/webhook processing.
- Keep migrations as a controlled release job, never on Worker startup or per request.

### Authentication and cryptography
- Verify Supabase JWTs server-side in a Worker-compatible implementation. Check issuer, audience, expiry, signature and verified-email claim; never trust decoded unsigned claims.
- Review Supabase Admin SDK for Node-only dependencies. If incompatible, isolate required Admin operations behind a compatible REST adapter using server-only service-role credentials.
- Use Web Crypto for HMAC/SHA-256 where possible. Razorpay webhook verification must use exact raw request bytes before JSON parsing and constant-time comparison.
- Preserve webhook event idempotency and durable event storage. Mandate authorisation alone must not grant paid access.

### Platform APIs
- Remove process, process.env, dotenv/config, Node HTTP server creation and signal handlers from the Worker entrypoint.
- Use typed Worker bindings for configuration and secrets.
- Audit every dependency for node: imports, native modules, filesystem use, sockets, unsupported timers and dynamic code evaluation.
- Use Workers-compatible logging and request IDs. Never log credentials, authorization headers, payment secrets, raw webhook bodies or customer PII.

### Request processing and security
- Recreate exact-origin CORS allowlisting; do not use wildcard origins with credentials.
- Recreate bounded body sizes, safe error mapping, security headers and route-level rate controls.
- Replace per-isolate in-memory rate limiting with Cloudflare WAF/rate limiting or a shared durable counter before relying on it for abuse prevention.
- Keep tenant/business/store resolution and RBAC server-side. Client-supplied IDs remain selectors, never proof of access.
- Preserve the billing/setup exceptions for expired businesses while protecting other business-scoped routes.

## 5. Incremental migration sequence

### Stage 0 — Freeze and baseline
1. Confirm the merged PR #5 and record the exact main SHA.
2. Run the full CI suite and save the Fastify route inventory.
3. Capture request/response fixtures for auth, tenant isolation, POS checkout, inventory, returns, purchasing, accounting, subscription and webhook routes.
4. Establish a rollback release of the existing Fastify API.

Exit gate: typecheck, build, tests and migration replay are green.

### Stage 1 — Worker compatibility spike
1. Add Hono and Wrangler to the API workspace.
2. Add a minimal worker.ts with /health and /ready.
3. Add Wrangler configuration with compatibility date and non-secret vars only.
4. Run local tests under workerd using Wrangler, not only Node.
5. Verify Turso HTTP connection, Supabase JWT verification and Web Crypto.

Exit gate: Worker starts locally, reaches disposable Turso, validates a test JWT and returns correct liveness/readiness responses.

### Stage 2 — Shared services and middleware
1. Extract framework-independent orchestration from Fastify handlers.
2. Implement Hono middleware for request ID, CORS, security headers, auth, business context, store scope, permissions and subscription status.
3. Map domain errors to the same stable HTTP status and JSON contract.
4. Keep business rules in existing service modules; do not duplicate stock, sales or accounting rules in handlers.

Exit gate: auth failures, unverified email, cross-tenant access, wrong-store access, role denial, expired subscription and safe errors match Fastify.

### Stage 3 — Route parity in risk order
1. Health/readiness and public SaaS plan catalogue.
2. Business context, onboarding and setup.
3. Catalogue, customers, suppliers and staff reads.
4. Inventory reads and controlled adjustments.
5. Purchase orders and goods receipts.
6. POS checkout, returns/voids and store-day/cash operations.
7. Finance journals, expenses and reports.
8. Subscription lifecycle and Razorpay subscription/webhook endpoints.

For every route compare method, path, auth, headers, status, response shape, validation, audit events and database side effects. Treat webhook raw-body handling as a dedicated tested route.

Exit gate: contract tests pass and critical operations preserve transactional/idempotent behaviour.

### Stage 4 — Worker staging and canary
1. Deploy a staging Worker with isolated staging secrets and a non-production Turso database.
2. Run migration replay against a fresh database and compatibility tests against disposable Turso.
3. Execute signup, business creation, trial, product import, opening stock, sale, refund, purchase receipt, journal balance, report and webhook replay.
4. Compare Fastify and Hono responses using sanitised fixtures. Never send production mutations to both APIs.
5. Route internal testers or a small approved pilot cohort to the Worker; keep Fastify as rollback.

Exit gate: no unexplained response drift, tenant leakage, duplicate posting, lost audit event or transaction inconsistency.

### Stage 5 — Production cutover
1. Confirm Cloudflare account limits, plan, observability, WAF/rate-limit settings and secrets.
2. Apply reviewed database migrations once, before dependent code is deployed.
3. Deploy an immutable Worker version; run smoke tests and monitor errors, latency and database failures.
4. Shift traffic gradually through routing/DNS or a controlled API hostname cutover.
5. Keep Fastify deployment and rollback procedure available for an agreed observation window.
6. Remove Fastify only after rollback criteria are met and business owners sign off.

Rollback triggers: tenant isolation/security defect, payment/webhook signature issue, duplicate or missing stock/sale/journal posting, elevated 5xx/latency, database transaction incompatibility or sustained readiness failure.

## 6. Cloudflare configuration and cost controls

- Use Wrangler for local workerd development, tests and immutable deployments.
- Keep non-secret settings in Worker vars; use Worker secrets for Turso tokens, Supabase service-role key and Razorpay secrets.
- Configure a compatibility date and review compatibility flags intentionally.
- Configure custom domains/routes only after staging verification.
- Workers Free has a daily request allowance and a strict CPU budget per invocation; the request allowance is shared across Workers on the account. I/O wait and CPU execution are different. Measure actual CPU time for auth, database orchestration and reports.
- Large reports, CSV exports and imports may need pagination, Queues or an asynchronous workflow. Do not assume one Worker request can run unbounded jobs.
- Confirm current Cloudflare pricing and limits at deployment time; do not hard-code plan limits into product promises.

## 7. Test strategy

- Unit tests for service rules, permission mapping, subscription gates, error mapping and validation.
- Worker runtime tests under workerd/Wrangler, not only Node's test runner.
- Contract tests comparing Fastify and Hono method/path/status/body/header behaviour.
- Database integration tests for fresh Turso migration replay, concurrent checkout, duplicate idempotency key, stock race, journal balancing and webhook replay.
- Security tests for cross-business/store access, missing/expired/forged token, CORS rejection, body limits, rate limiting, secret redaction and webhook signature mismatch.
- End-to-end tests for store setup and a representative retail day with sales, returns, cash close and finance reconciliation.

## 8. Definition of done

- [ ] All API routes have a documented Fastify-to-Hono parity result.
- [ ] Worker compatibility is proven for every runtime dependency.
- [ ] Supabase JWT and Admin flows work without Node-only assumptions.
- [ ] Turso transactions and Drizzle operations pass concurrency/integration tests.
- [ ] Razorpay raw-body verification and idempotency pass Worker-runtime tests.
- [ ] Auth, tenant/store RBAC, subscription gate, audit and security headers match baseline.
- [ ] WAF/shared rate limiting, logs, alerts, secrets and rollback are configured.
- [ ] Staging end-to-end tests pass; production canary has no critical data-integrity or security defects.
- [ ] Fastify rollback is retained until formal acceptance.

## 9. Explicitly out of scope

- Migrating the database from Turso to D1.
- Splitting the modular monolith into microservices.
- Dynamic QR or PhonePe/Paytm/Razorpay merchant APIs for retailer checkout.
- Mixing AI-BOS subscription receipts with each retailer's own customer sales collections.
- Claiming offline POS, multi-counter sync or statutory accounting/tax certification.
