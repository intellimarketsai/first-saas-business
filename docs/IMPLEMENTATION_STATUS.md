# Implementation Status

**Branch:** `feat/turso-supabase-foundation`  
**Status:** Core foundation and initial retail transaction workflows implemented; still under development and not production-ready.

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
- Turso/libSQL Drizzle client, configuration and SQL migrations.
- User profile, business, store, membership, role/permission and audit-event schema.
- Server-side Supabase access-token verification and verified identity profile sync.
- `GET /auth/me` and `POST /businesses` API routes.
- Business workspace provisioning and business/store membership permission-resolution services.
- Product categories, products, barcode identifiers and business-scoped SKU/barcode uniqueness.
- Product category, product search, barcode lookup, stock balance and movement history HTTP routes.
- Append-only inventory movement ledger and transactionally maintained store/product balances.
- Integer quantity precision (millionths of base unit) and integer money precision (paise).
- Inventory idempotency and non-negative stock protection.
- Atomic POS checkout using catalogue prices, per-line discounts/tax, split payment allocations, store-scoped receipt numbering and idempotent requests.
- Sale history and receipt detail HTTP routes.
- Atomic partial sale returns with cumulative return-quantity limits, prorated original line values, refund allocations and optional restocking.
- Full-sale void workflow with manager-only permission, full-value refund allocations matching original tender methods/amounts, complete stock reversal, unique void record/number and audit event; sales remain immutable.
- Store-scoped write coordination, SQLite immediate transactions and bounded retries across inventory, checkout, returns/voids, goods receipts, store-day cash operations, expenses and supplier payable writes.
- One shared libSQL client per API instance, foreign-key enforcement on every runtime connection, startup environment validation, graceful shutdown, and separate liveness/readiness endpoints.
- Concurrency stress tests for stock deductions, POS checkout and cash drawer payouts; each asserts exact stock/cash invariants under simultaneous requests.
- Immutable sale, sale-line, payment, return, refund, goods-receipt and inventory-movement records.
- Supplier records and goods-receipt workflows with store-scoped receipt numbering, idempotency and atomic stock increases.
- Supplier, goods-receipt, sale-return and refund HTTP routes.
- Store-day opening/closing workflows using the store's timezone and one session per local business date.
- Cash drawer event ledger with opening float, cash sale and cash refund events; checkout requires an open store day, and cash refunds cannot exceed recorded drawer cash.
- Closing cash reconciliation with expected balance, counted balance and variance.
- Store-day status/current, open and close HTTP routes.
- Cash drawer cash-in, cash-out, cash-drop and payout adjustment events with idempotency, audit records and overdraw protection.
- Immutable expense ledger with cash expenses atomically recorded as drawer payouts.
- Supplier invoice records, partial/full payment allocations, outstanding payable balances and cash-payment drawer reconciliation.
- Business-scoped customer records, optional customer association on POS sales and customer purchase history.
- Team member assignment for already-verified accounts, role-based permissions, selected-store access and soft removal.
- Store-day daily summary report API and dashboard metrics for sales, returns, expenses, payment mix, cash reconciliation and top products.
- Weekly store operating schedule configuration and read/update APIs using local HH:MM times.
- Business/store membership and permission checks in the implemented business-specific routes.
- Isolated libSQL test database helper that applies all SQL migrations in order.
- Supabase email/password signup and login screens, verified-account onboarding and business/store selection.
- Authenticated Next.js workspace with product catalogue, barcode-first POS, current stock availability display, split-tender payment entry, in-page idempotent checkout retries, customer directory, team access, inventory, purchasing, sales/returns/voids, store operations and expense screens.
- POS remains online-only until terminal-scoped stock allocation and offline sync are implemented; see ADR-0004.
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
- No deployed Supabase project configuration, password reset or email-delivered team invitations; employees must self-register, verify and sign in before assignment.
- No shared authorization middleware applied to every business-specific route; current routes perform explicit server-side context resolution.
- No purchase orders, invoice line matching, supplier credits/debit notes, AP aging or supplier statement reconciliation.
- No double-entry accounting, bank reconciliation, tax-deductible expense treatment or financial close.
- No COGS/margin calculations, inventory valuation, tax reporting or downloadable management reports.
- No loyalty points, customer segmentation, marketing consent/preferences or PII retention/export workflows.
- No employee shifts, cashier-specific tills or shift handover workflow.
- No sale voids, exchanges, refund-provider integration, original-tender reconciliation or refund approval workflow.
- No automatic scheduled opening/closing, staff shift sessions, till assignment or cash adjustment approval workflow.
- Payment rows record tender/refund allocations and references only; they do not prove provider settlement.
- GST component splitting, statutory invoice compliance and tax treatment still require qualified domain validation.
- No inventory concurrency stress test, offline synchronization or multi-counter conflict/reconciliation.
- No production secrets, rate limiting, CORS/origin policy, backups, restore drills, monitoring or deployment validation.
- No full HTTP integration tests for Supabase-authenticated product, inventory, purchasing, sales and returns routes.

## Next vertical slices
1. Add HTTP integration tests for authenticated business routes, permission denial and cross-tenant/store isolation.
2. Add inventory and checkout concurrency stress tests plus safe retry handling for transient libSQL write contention.
3. Implement sale voids and exchanges as immutable reversal workflows.
4. Add purchase orders, supplier invoices/payments and reconciliation around the existing goods-receipt foundation.
5. Add scheduled opening/closing reminders, staff shifts and controlled cash-in/cash-out/cash-drop workflows.
6. Add employee shifts, loyalty/CRM policy, supplier purchase orders/credits, COGS and downloadable management reports; revisit TiDB only after measuring query/data needs.
7. Complete security, backup/restore, monitoring and deployment validation before any live customer transactions.

Do not use this scaffold for live retail transactions until the remaining security, concurrency, accounting and operational controls are validated.
