# Part 20 — Phase 2 Batch B: remaining write-path migration

**Branch:** `feat/part-20-phase-2-write-migration-b`  
**Stacked on:** `feat/part-20-phase-2-write-migration-staging` (PR #10)  
**Deployment:** none. Fastify remains untouched and is still the production/rollback API.

## 1. Corrected route inventory

The previous 84 figure was an incomplete source scan. A generic scan of all typed and untyped `app.get/post/put/patch/delete` registrations in `apps/api/src/app.ts` finds **94 literal declarations**. The team-status loop creates two additional runtime routes (`suspend` and `reactivate`), so the Fastify application has **96 runtime route handlers**.

| Method | Literal declarations |
|---|---:|
| GET | 43 |
| POST | 38 |
| PUT | 5 |
| PATCH | 7 |
| DELETE | 1 |
| **Total** | **94** |
| Generated team status routes | **2** |
| **Runtime total** | **96** |

### Write-route migration status

All **53 write handlers** (51 literal write declarations plus the two generated team status routes) now have Hono Worker counterparts. Batch A contributed the first 8 POS/inventory/purchasing/accounting handlers. Batch B migrates the remaining 43 write handlers. The Hono team status route uses a constrained `:action` parameter and only accepts `suspend` or `reactivate`.

Worker coverage also includes 14 GET handlers carried from Phase 1. The remaining 29 GET-only handlers are explicitly listed below; this PR does not claim full read-route parity.

## 2. Batch B migrated write handlers

### Workspace, stores, catalogue and onboarding
- `POST /businesses`
- `POST /businesses/:businessId/stores`
- `PATCH /businesses/:businessId/stores/:storeId`
- `POST /products`
- `PATCH /products/:productId`
- `POST /products/import`
- `POST /product-categories`
- `PATCH /product-categories/:categoryId`
- `PUT /business-profile`
- `PUT /setup/steps/:stepKey`

### Inventory, sales, suppliers and operations
- `PUT /inventory/reorder-levels`
- `POST /inventory/transfers`
- `POST /inventory/counts`
- `PUT /inventory/counts/:countId/items/:productId`
- `POST /inventory/counts/:countId/complete`
- `POST /suppliers`
- `POST /sales/:saleId/returns`
- `POST /sales/:saleId/void`
- `POST /operations/day/open`
- `POST /operations/day/close`
- `PUT /operations/schedule`
- `POST /operations/cash-events`
- `POST /expenses`
- `POST /customers`
- `PATCH /customers/:customerId`
- `POST /ai/agents/run`

### Staff, RBAC, billing and integrations
- `POST /team/members`
- `POST /team/invitations`
- `DELETE /team/members/:membershipId`
- `PATCH /team/members/:membershipId`
- `POST /team/members/:membershipId/suspend`
- `POST /team/members/:membershipId/reactivate`
- `POST /saas/checkout`
- `POST /saas/subscription/trial`
- `POST /saas/plan-requests`
- `POST /saas/subscription/cancel`
- `POST /saas/subscription/reactivate`
- `POST /supplier-invoices`
- `POST /supplier-invoices/:invoiceId/payments`
- `POST /integrations/hardware/devices`
- `PATCH /integrations/hardware/devices/:deviceId`
- `POST /integrations/hardware/devices/:deviceId/heartbeat`
- `POST /integrations/connections`
- `PATCH /integrations/connections/:connectionId`
- `POST /webhooks/razorpay`

The eight Batch A handlers remain present: sale checkout, inventory movement, goods receipt, purchase-order create/approve/cancel, journal create/reverse.

## 3. Service reuse and invariants

The Worker invokes the same domain service functions used by Fastify. It does not reimplement inventory, tax, pricing, subscription entitlement, cash-drawer, payable, journal or AI calculations.

- Money fields remain integer minor units (paise); request guards reject non-integer money values for migrated financial writes.
- Stock quantities remain integer micros.
- Idempotency-aware services retain their existing replay/conflict semantics.
- Transactional service boundaries remain intact, including sale return/void, inventory transfer/count completion, supplier payable payments and accounting postings.
- Tenant context is resolved from the verified identity and the `X-Business-Id` / `X-Store-Id` headers; destination stores for transfers are resolved independently within the same business.
- Existing service-layer RBAC and audit-event logic remain authoritative.
- Plan-capacity checks remain on product, store and staff provisioning routes.
- Staff invitations require `SUPABASE_SERVICE_ROLE_KEY`; missing key fails closed with HTTP 503.
- Fastify source, handlers, schemas, Node server and production traffic are unchanged.

## 4. Razorpay webhook raw-body verification

The Worker reads `request.arrayBuffer()` and verifies the signature against those exact bytes before JSON parsing. It passes the configured Worker webhook secret into the existing webhook processor; the Node/Fastify default continues to use its existing environment lookup.

Local mock mode:
- `RAZORPAY_WEBHOOK_TEST_MODE=true`
- `RAZORPAY_WEBHOOK_TEST_SECRET=<local-only-secret>`
- HMAC-SHA256 signature in `x-razorpay-signature`
- Event identifier in `x-razorpay-event-id`

Mock mode verifies the signature and returns a mock acknowledgement only; it does not write webhook, subscription or payment records. It is rejected when `APP_ENV=production`. Real mode uses `RAZORPAY_WEBHOOK_SECRET` and the existing idempotent transactional `processRazorpayWebhook` service.

## 5. Read-only routes still pending

The remaining 29 Fastify GET handlers have not yet been ported:
- `GET /inventory/counts`
- `GET /inventory/counts/:countId`
- `GET /products/by-barcode/:barcode`
- `GET /sales`
- `GET /sales/:saleId`
- `GET /suppliers`
- `GET /purchasing/receipts`
- `GET /purchasing/receipts/:receiptId`
- `GET /sales/:saleId/returns`
- `GET /operations/day/current`
- `GET /operations/schedule`
- `GET /expenses`
- `GET /customers`
- `GET /customers/:customerId`
- `GET /team/members`
- `GET /saas/plans`
- `GET /saas/subscription`
- `GET /saas/invoices`
- `GET /setup/readiness`
- `GET /supplier-invoices`
- `GET /purchasing/orders`
- `GET /accounting/accounts`
- `GET /accounting/journals`
- `GET /accounting/reports/trial-balance`
- `GET /accounting/reports/profit-and-loss`
- `GET /accounting/reports/balance-sheet`
- `GET /accounting/reports/general-ledger`
- `GET /integrations/hardware/devices`
- `GET /integrations/connections`

The list contains 29 handlers; `/health`, `/ready`, auth, business/store reads, products/categories, inventory balance/low-stock/movements and dashboard reports are already present in the Worker.

## 6. Deployment-time configuration inventory

### Cloudflare Worker secrets
- `TURSO_DATABASE_URL`
- `TURSO_AUTH_TOKEN`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-only; invitations/admin API)
- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET`

### Cloudflare Worker non-secret variables
- `WEB_ORIGINS` — exact comma-separated production frontend origins
- `APP_ENV=production`
- `RATE_LIMIT_MODE=cloudflare`
- `RATE_LIMIT_REQUESTS=120`
- `RATE_LIMIT_WINDOW_SECONDS=60`
- `RAZORPAY_MODE=test` initially; change to `live` only after payment/KYC approval
- `RAZORPAY_PLAN_STARTER`
- `RAZORPAY_PLAN_GROWTH`
- `RAZORPAY_PLAN_SCALE`

### Cloudflare binding
- `API_LIMITER` — provision a Rate Limiting binding and replace sample namespace ID `1001` with the real account namespace ID. Do not use mock/off mode in production.

### Local-only webhook test variables
- `RAZORPAY_WEBHOOK_TEST_MODE=true`
- `RAZORPAY_WEBHOOK_TEST_SECRET`

Never set the test mode variables in production. Keep secrets in Wrangler/Cloudflare secret storage, not in Git.

### Frontend/build configuration
The existing Next.js deployment still needs its public Supabase URL/anon key and public app URL configured according to the frontend `.env.example`. Public legal entity/address/support variables also need real approved values before launch. These are separate from Worker secrets.

## 7. Validation and release boundary

CI must verify root typecheck/build, Wrangler dry-run, local workerd smoke, Worker webhook/rate-limit contract tests and the existing API/database suite. No Turso/Supabase credentials, Razorpay keys, Cloudflare account ID, live deployment, DNS change or traffic cutover is needed to build and test this code.

The Worker must not receive production traffic until disposable staging tests, write-path integration tests, cross-business/store authorization tests, webhook signature tests, Cloudflare rate-limit binding verification and rollback checks have passed.
