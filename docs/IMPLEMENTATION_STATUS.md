# Implementation Status

**Branch:** `feat/turso-supabase-foundation`  
**Status:** Core foundation and first catalogue/inventory slice under active development; not production-ready.

## Repository strategy
- Preserve the no-API demonstration in `demo/` unchanged.
- Build the real application separately under `apps/`.
- Keep one authoritative TypeScript backend for business operations.
- Start as a modular monolith.
- Use one shared Turso database with business-scoped rows for the initial customer cohort.

## Current architecture decision
- Frontend: Next.js, React and TypeScript.
- API/business logic: Fastify and TypeScript.
- Authentication: Supabase Auth. Passwords, email verification and auth sessions remain in Supabase; never store passwords or raw access tokens in Turso.
- Operational database: Turso/libSQL with Drizzle ORM.
- Analytics: generate initial reports from operational records. TiDB is deferred until a separate analytical read model is justified.
- AI: later, with deterministic business records remaining the source of truth.

## Implemented in the current branch
- pnpm workspace, Next.js shell and Fastify API shell.
- Turso/libSQL Drizzle client, configuration and initial identity/business migration.
- User profile, business, store, membership, role/permission and audit-event schema.
- Server-side Supabase access-token verification and verified identity profile sync.
- `GET /auth/me` and `POST /businesses` API routes.
- Business workspace provisioning and business/store membership permission-resolution services.
- Product category, product, barcode, stock movement and stock balance schema migration.
- Product creation service with business-scoped SKU/barcode uniqueness.
- Inventory movement service with append-only movement records, paise/microunit integer representation, idempotency-key handling and non-negative stock protection.
- Product category, product search, barcode lookup, stock balance and movement history HTTP routes with server-resolved business/store permissions.
- Atomic POS checkout using catalogue prices, per-line discounts/tax, split payment allocations, store-scoped receipt numbering and idempotent requests.
- Sale history and receipt detail HTTP routes; sale headers, lines, payments and stock movements are written in one database transaction.
- Supplier records and goods-receipt workflows with store-scoped receipt numbering, idempotency, immutable receipt records and atomic stock increases.
- Supplier and goods-receipt HTTP routes protected by server-resolved business/store membership and purchasing permissions.
- Database triggers prevent edits/deletions of completed sales, sale lines, payment allocations and inventory movements; corrections require future reversal workflows.
- Isolated libSQL test database helper that applies all SQL migrations in order.
- A no-API fictional supermarket demo in `demo/`, which remains separate and must stay intact.

## Product and inventory design rules
- Business is the tenant; stores/branches belong to a business.
- Supabase verifies identity. Turso owns application profile, business and operational data.
- Never trust client-supplied user_id, business_id or store_id as authorization. Resolve membership and permissions on the server.
- Product SKU and barcode uniqueness are scoped to a business.
- Quantity is stored as integer millionths of the product's base unit (scale 1,000,000); monetary values are integer paise.
- Stock movements are the auditable source of truth; stock balance is a transactionally maintained projection.
- Movement idempotency keys are unique per business. Replays with mismatched payloads are rejected.
- Negative stock is blocked by default. Offline multi-counter oversell/conflict policy is not yet implemented.
- TiDB is not part of the first-customer deployment. Do not add a dual-write path.

## Known gaps — not production-ready
- No complete signup/login frontend or deployed Supabase project configuration.
- No shared authorization middleware applied to every business-specific HTTP route.
- Product and inventory service APIs are not yet exposed through authenticated HTTP routes.
- No product category management API, product search/list pagination or barcode lookup route.
- No returns/refunds/voids, purchase orders, supplier invoices/payments or daily opening/closing modules.
- No payment gateway integration; payment rows currently record tender allocations and references only.
- GST component splitting, invoice compliance and tax calculations still require qualified domain validation.
- No inventory concurrency stress test, offline synchronization or multi-counter conflict/reconciliation.
- No production secrets, rate limiting, CORS/origin policy, backups, restore drills, monitoring or deployment validation.
- No full HTTP integration tests for Supabase-authenticated business/product workflows.

## Next vertical slices
1. Confirm the latest CI run passes typecheck, build, migrations and isolated database tests.
2. Add HTTP integration tests for authenticated product, inventory and sales routes, including permission denial and cross-tenant/store isolation.
3. Add inventory concurrency stress tests and safe retry handling for transient libSQL write contention.
4. Implement returns, voids and refund/reversal workflows without editing immutable source records.
5. Add returns/refunds/voids using immutable reversal records and compensating stock movements.
6. Add purchase orders, supplier invoices/payments and reconciliation around the existing goods-receipt foundation.
7. Add daily opening/closing events and configurable store schedules.
8. Generate reports from operational records; revisit TiDB only after measuring query/data needs.

Do not use this scaffold for live retail transactions until security, concurrency, backup/restore and operational validation are complete.
