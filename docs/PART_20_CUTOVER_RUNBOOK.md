# Part 20 Cutover Runbook

**Current boundary:** Hono Worker is a parallel runtime. Fastify remains the production API and rollback target. Do not change DNS or route production traffic until every staging gate below passes.

## 0. Required accounts and decisions

- Cloudflare account with Workers enabled and a Rate Limiting binding available.
- Turso staging and production databases, with migrations applied and backups configured.
- Supabase project(s), Auth redirect URLs and production site URL configured.
- Vercel project for the Next.js frontend and verified production domain.
- Razorpay account/KYC and approved plan IDs if SaaS subscription checkout is enabled.
- Final production frontend origin(s), legal entity details, support contacts and approved legal copy.

## 1. Prepare repository and install

After merging the Phase 3 PR:

```bash
git checkout main
git pull --ff-only
corepack enable
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm --filter @ai-bos/api worker:dry-run
pnpm --filter @ai-bos/api worker:smoke
pnpm --filter @ai-bos/api test
```

Do not run migrations against production during this step.

## 2. Create isolated staging infrastructure

1. Create a disposable Turso database and issue a least-privilege auth token.
2. Create a separate Supabase staging project; configure email verification and allowed redirect URLs.
3. Apply schema migrations to staging only:

```bash
pnpm --filter @ai-bos/api db:migrate
```

4. Create staging business/store fixtures for owner, manager, cashier, second store and second business.
5. Configure a Cloudflare staging Worker environment and an exact staging frontend origin.

## 3. Configure Worker secrets

Set secrets through Cloudflare/Wrangler secret storage; never commit values:

```bash
pnpm --filter @ai-bos/api exec wrangler secret put TURSO_DATABASE_URL
pnpm --filter @ai-bos/api exec wrangler secret put TURSO_AUTH_TOKEN
pnpm --filter @ai-bos/api exec wrangler secret put SUPABASE_URL
pnpm --filter @ai-bos/api exec wrangler secret put SUPABASE_ANON_KEY
pnpm --filter @ai-bos/api exec wrangler secret put SUPABASE_SERVICE_ROLE_KEY
pnpm --filter @ai-bos/api exec wrangler secret put RAZORPAY_KEY_ID
pnpm --filter @ai-bos/api exec wrangler secret put RAZORPAY_KEY_SECRET
pnpm --filter @ai-bos/api exec wrangler secret put RAZORPAY_WEBHOOK_SECRET
```

Razorpay secrets are required only when enabling the provider integration. Start with test credentials and test mode.

## 4. Configure non-secret Worker variables and bindings

In `apps/api/wrangler.jsonc` / Cloudflare environment configuration, set:

- `WEB_ORIGINS`: comma-separated exact HTTPS origins; no wildcard.
- `APP_ENV=staging` (production only at final release).
- `RATE_LIMIT_MODE=cloudflare`.
- `RATE_LIMIT_REQUESTS=120` and `RATE_LIMIT_WINDOW_SECONDS=60` (adjust after load testing).
- `RAZORPAY_MODE=test` initially.
- `RAZORPAY_PLAN_STARTER`, `RAZORPAY_PLAN_GROWTH`, `RAZORPAY_PLAN_SCALE` after creating provider plans.
- `API_LIMITER`: Cloudflare Rate Limiting binding with a unique namespace ID. Do not ship mock/off mode to production.

Deploy only after setting the correct Cloudflare account and Worker configuration:

```bash
pnpm --filter @ai-bos/api exec wrangler whoami
pnpm --filter @ai-bos/api worker:dry-run
pnpm --filter @ai-bos/api exec wrangler deploy
```

The `ratelimits` binding is declared in `apps/api/wrangler.jsonc`; replace its sample namespace ID with the namespace allocated in your Cloudflare account. Keep staging and production bindings/configurations separate. Never use mock/off mode in production.

Never configure `RAZORPAY_WEBHOOK_TEST_MODE` or `RAZORPAY_WEBHOOK_TEST_SECRET` in production.

## 5. Staging validation

Run the Worker locally with disposable credentials or deploy to a staging Worker:

```bash
cp apps/api/.dev.vars.example apps/api/.dev.vars
# Fill only staging credentials in apps/api/.dev.vars
pnpm --filter @ai-bos/api worker:dev
```

For the staging integration script, create `apps/api/.staging.env` from `.staging.env.example`, then run:

```bash
pnpm --filter @ai-bos/api worker:staging:test
```

Before cutover, verify:
- All 96 Fastify runtime routes are covered by Worker route parity tests.
- Supabase verified/unverified/expired tokens behave correctly.
- Cross-business and cross-store reads/writes are denied.
- Owner/manager/cashier RBAC matches Fastify.
- POS checkout, refunds/voids, inventory transfers/counts, receipts, supplier payables and journals pass transaction/idempotency/replay tests.
- Opening stock, damage/write-off and stock-count variance post balanced Inventory Asset / equity or variance journals; forced journal failure rolls back stock and movement rows.
- Goods receipts debit Inventory Asset and credit GRNI; a linked supplier invoice clears GRNI and books any receipt/invoice difference to Purchase Price Variance without a second Inventory Asset debit.
- Review `docs/INVENTORY_COSTING_AND_ACCOUNTING_POLICY.md` with the retailer's accountant. Pilot uses sale-time product cost snapshots and explicit movement cost overrides; WAC is deferred until multi-store valuation lifecycle coverage is implemented.
- Reconcile opening stock quantity and paise valuation before first live sale; historical sales require an approved COGS backfill if they predate posted COGS journals.
- Monetary amounts remain integer paise; stock quantities remain integer micros.
- Duplicate and invalid Razorpay signatures are rejected; real webhook event replay is idempotent.
- Cloudflare rate-limit binding is active under load and produces expected 429 responses.
- CORS accepts only the exact configured origins.
- Database backup/restore and operational alerting are tested.

## 6. Vercel frontend configuration

Configure these Vercel environment variables (use the production Worker URL and verified Supabase project):
- `NEXT_PUBLIC_API_BASE_URL`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Configure legal public values:
- `NEXT_PUBLIC_LEGAL_ENTITY`
- `NEXT_PUBLIC_BUSINESS_ADDRESS`
- `NEXT_PUBLIC_SUPPORT_EMAIL`
- `NEXT_PUBLIC_SUPPORT_PHONE`

Set Supabase Auth site URL/redirect allow-list to the final Vercel/custom domain. Keep public anon keys public; service-role and database tokens must never enter frontend variables.

Use the Vercel CLI from the repository root (first link the correct Vercel project). Each `env add` command prompts for the value; select the Production environment and add Preview too if you use preview deployments:

```bash
corepack pnpm dlx vercel login
corepack pnpm dlx vercel link
corepack pnpm dlx vercel env add NEXT_PUBLIC_API_BASE_URL production
corepack pnpm dlx vercel env add NEXT_PUBLIC_SUPABASE_URL production
corepack pnpm dlx vercel env add NEXT_PUBLIC_SUPABASE_ANON_KEY production
corepack pnpm dlx vercel env add NEXT_PUBLIC_LEGAL_ENTITY production
corepack pnpm dlx vercel env add NEXT_PUBLIC_BUSINESS_ADDRESS production
corepack pnpm dlx vercel env add NEXT_PUBLIC_SUPPORT_EMAIL production
corepack pnpm dlx vercel env add NEXT_PUBLIC_SUPPORT_PHONE production
corepack pnpm dlx vercel env pull .env.production.local
corepack pnpm dlx vercel deploy --prod
```

Verify the linked project/team before adding values. Repeat `vercel env add` for Preview only when preview deployments need their own non-production API and Supabase project values.

## 7. Production release and cutover

1. Take a verified Turso backup and record the current Fastify deployment/version.
2. Apply reviewed additive migrations; confirm Fastify remains healthy against the schema.
3. Deploy Worker with production secrets, exact `WEB_ORIGINS`, `APP_ENV=production`, Cloudflare rate-limit binding and Razorpay live settings only if approved.
4. Smoke-test `/health` and `/ready`; verify authenticated read and controlled write flows with a dedicated internal test business.
5. Shift a small canary percentage/API path to Worker only after all staging gates pass. Monitor error rate, latency, DB contention, rate-limit responses, payment webhook delivery and audit logs.
6. Increase traffic gradually. Keep Fastify deployment and rollback routing ready throughout the observation window.

## 8. Rollback

Rollback immediately if tenant isolation, balances, stock, payment state, idempotency, audit logs or error/latency SLOs regress:

1. Route API traffic back to the unchanged Fastify deployment.
2. Disable Worker traffic; do not delete Worker or its logs until incident review is complete.
3. Pause writes if data consistency is uncertain. Do not automatically reverse committed transactions.
4. Compare audit events, sales, inventory movements, supplier balances, journals and webhook event IDs between runtimes.
5. Restore from backup only under an approved recovery plan; never blindly replay POS/accounting writes.
6. Fix forward, repeat staging gates, then schedule a new canary.

## 9. Consolidated deployment configuration

### Worker secrets
- `TURSO_DATABASE_URL`
- `TURSO_AUTH_TOKEN`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `RAZORPAY_KEY_ID` (optional until provider checkout)
- `RAZORPAY_KEY_SECRET` (optional until provider checkout)
- `RAZORPAY_WEBHOOK_SECRET` (optional until real webhook processing)

### Worker variables
- `WEB_ORIGINS`
- `APP_ENV`
- `RATE_LIMIT_MODE`
- `RATE_LIMIT_REQUESTS`
- `RATE_LIMIT_WINDOW_SECONDS`
- `RAZORPAY_MODE`
- `RAZORPAY_PLAN_STARTER`
- `RAZORPAY_PLAN_GROWTH`
- `RAZORPAY_PLAN_SCALE`

### Cloudflare binding
- `API_LIMITER` (Rate Limiting binding; unique namespace ID)

### Local-only test variables
- `RAZORPAY_WEBHOOK_TEST_MODE`
- `RAZORPAY_WEBHOOK_TEST_SECRET`

### Frontend public variables
- Existing `apps/web/.env.example` Supabase/app URL variables.
- `NEXT_PUBLIC_LEGAL_ENTITY`, `NEXT_PUBLIC_BUSINESS_ADDRESS`, `NEXT_PUBLIC_SUPPORT_EMAIL`, `NEXT_PUBLIC_SUPPORT_PHONE`.

Keep all production secrets out of GitHub source, Actions logs and Vercel public variables.
