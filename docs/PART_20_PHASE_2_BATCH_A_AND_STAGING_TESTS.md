# Part 20 — Phase 2 Batch A + staging readiness

**Branch:** `feat/part-20-phase-2-write-migration-staging`  
**Base:** `main` (after merged PR #9)  
**Deployment:** none. Fastify remains untouched and remains the production/rollback API.

## 1. Fastify write-path audit

The existing route registration remains in `apps/api/src/app.ts`; the write handlers delegate into domain services rather than owning financial or inventory calculations.

| Domain | Existing service boundary | Existing safety properties | Batch A |
|---|---|---|---|
| POS checkout | `createSale` | Store write lock, immediate DB transaction, idempotency fingerprint, stock decrement guard, integer-paise BigInt pricing/tax, cash drawer event, journal posting, audit event | Migrated |
| Inventory adjustment | `recordInventoryMovement` | Permission check, business/store-scoped reads/writes, idempotency replay/conflict, non-negative stock guard, write lock + transaction, audit event | Migrated |
| Purchasing receipt | `receiveGoods` | Supplier/product/business checks, PO outstanding quantity checks, integer-paise receipt valuation, stock increment, movement, audit event, idempotency, transaction | Migrated |
| Purchase orders | `createPurchaseOrder`, `approvePurchaseOrder`, `cancelPurchaseOrder` | Store-scoped transactional writes, idempotent create, lifecycle checks, audit events | Migrated |
| Accounting journals | `createJournalEntry`, `reverseJournalEntry` | Integer paise, balanced debit/credit validation, business/store-scoped account lookups, idempotency, transaction, audit event | Migrated |

The Worker calls these same service functions; it does not duplicate their financial math or persistence logic. The service layer remains responsible for permission enforcement and transactional invariants.

### Additional audit notes

- `createSale` posts stock movements, payment allocations, cash drawer activity and the sales journal inside the same transaction. The Worker does not split those writes into independent requests.
- `recordInventoryMovement` uses a per-store write lock and conditional stock update; negative available stock remains rejected.
- `receiveGoods` and purchase-order services validate the business, store, supplier, product and order relationships before committing.
- `createJournalEntry` validates that debits and credits balance exactly in integer paise. No floating-point currency conversion was added.
- Every migrated write route requires a verified Supabase user, business context, store context and active subscription before calling the service.
- Fastify route handlers, schemas and production routing are unchanged.

## 2. Hono Worker Batch A routes

- `POST /sales`
- `POST /inventory/movements`
- `POST /purchasing/receipts`
- `POST /purchasing/orders`
- `POST /purchasing/orders/:orderId/approve`
- `POST /purchasing/orders/:orderId/cancel`
- `POST /accounting/journals`
- `POST /accounting/journals/:entryId/reverse`

Batch A is now complemented by Phase 2 Batch B. The remaining Fastify write handlers—including sale returns/voids, supplier invoices/payments, store-day operations, expenses, catalogue writes, transfers/counts, staff/setup, SaaS billing, integrations and Razorpay webhooks—are migrated in `docs/PART_20_PHASE_2_BATCH_B_WRITE_MIGRATION.md`. All Fastify write handlers are represented in the Worker; 29 read-only GET handlers remain.

## 3. Cloudflare rate limiting

The Worker supports:
- `RATE_LIMIT_MODE=mock`: process-local deterministic limiter for local development and tests only.
- `RATE_LIMIT_MODE=cloudflare`: uses the Cloudflare `API_LIMITER` Rate Limiting binding; missing binding or binding errors fail closed with HTTP 503.
- `RATE_LIMIT_MODE=off`: development-only; production rejects it.

The committed Wrangler config includes a sample binding namespace ID `1001`, with 120 requests per 60-second window. Before production, replace the sample namespace ID with the real Cloudflare Rate Limiting namespace ID and set `RATE_LIMIT_MODE=cloudflare` in the production Worker environment. Do not deploy production with mock mode. The middleware hashes the bearer authorization value and route family for authenticated requests, with source-IP fallback for anonymous traffic. Cloudflare's limiter is approximate and counted per Cloudflare location; it is not a strict global quota. The process-local mock is not a production control.

## 4. One-command staging checks

From `apps/api`:

1. Copy `.staging.env.example` to `.staging.env`.
2. Fill a disposable staging Worker URL, a short-lived verified Supabase access token, an authorized business/store, a second store in the same business that the user must not access, and a separate business/store the user must not access.
3. Run:

```bash
pnpm worker:staging:test
```

The script is read-only. It checks health, authenticated profile, business context, catalogue, inventory balances, daily summary, missing-token rejection, cross-store denial and cross-business denial. It does not mutate inventory or create sales. It needs `curl` and a deployed staging Worker with real Turso/Supabase bindings.

## 5. Required environment and secrets

### Existing Worker secrets/bindings
- `TURSO_DATABASE_URL` — disposable staging Turso database URL.
- `TURSO_AUTH_TOKEN` — staging Turso auth token.
- `SUPABASE_URL` — staging Supabase project URL.
- `SUPABASE_ANON_KEY` — staging Supabase anon/publishable key.
- `WEB_ORIGINS` — exact comma-separated frontend origin(s), no wildcard.
- `APP_ENV` — set to `production` for production environment.
- `API_LIMITER` — Cloudflare Rate Limiting binding configured in Wrangler.
- `RATE_LIMIT_MODE` — `mock` locally; `cloudflare` in staging/production.

### Staging test file only
- `API_BASE_URL`
- `SUPABASE_ACCESS_TOKEN`
- `BUSINESS_ID`
- `STORE_ID`
- `OTHER_BUSINESS_ID`
- `OTHER_STORE_ID`

Never commit real values. The staging token should be short-lived and belong to a verified test user.

## 6. Validation and remaining gates

Automated CI must pass typecheck, build, Wrangler dry-run, workerd smoke, Worker contract tests and existing API/database tests.

Still required with credentials:
- Run the read-only staging script against disposable Turso + staging Supabase.
- Exercise invalid/expired/unverified tokens and cross-store isolation with fixtures.
- Run write-path integration tests against disposable data before any production routing.
- Validate Cloudflare Rate Limiting binding in deployed staging (the mock tests do not prove edge enforcement).
- Verify production CORS origins and real namespace ID.

No production deploy, DNS change, traffic cutover, secret upload or Fastify modification is part of this PR.
