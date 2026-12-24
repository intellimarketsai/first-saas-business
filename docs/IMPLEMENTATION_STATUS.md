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
- Store management: create stores, edit branch identity/address/timezone, activate/deactivate with audit events, active-store safeguard and open-store-day deactivation guard; permission-gated management listing includes inactive stores.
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
- Physical stocktake/cycle-count workflow with draft snapshots, per-product counted quantities, variance review, stale-snapshot protection, atomic completion and immutable adjustment movements.
- Store-specific reorder points and suggested reorder quantities; low-stock API reports below-threshold and zero-balance products without leaking other stores.
- Atomic inter-store stock transfers: both stores must be active and accessible to the actor; paired transfer-out/transfer-in ledger entries, source/destination balance updates and audit event commit together. Transfer retries are idempotent and mismatched key reuse is rejected.
- Per-store low-stock monitoring with configurable reorder point and suggested replenishment quantity; zero-stock products are included once a reorder rule exists. Reorder-rule changes are permission-gated and audited.
- Atomic POS checkout using catalogue prices, per-line discounts/tax, split payment allocations, store-scoped receipt numbering and idempotent requests.
- Cash tender records the amount received separately from the amount applied to the sale; change due is calculated from the difference and is excluded from cash drawer sales/revenue. Non-cash methods cannot submit cash-received values; cash received cannot be less than the cash allocation.
- Sale history and receipt detail HTTP routes.
- Atomic partial sale returns with cumulative return-quantity limits, prorated original line values, refund allocations and optional restocking.
- Full-sale void workflow with manager-only permission, full-value refund allocations matching original tender methods/amounts, complete stock reversal, unique void record/number and audit event; sales remain immutable.
- Store-scoped write coordination, SQLite immediate transactions and bounded retries across inventory, checkout, returns/voids, goods receipts, store-day cash operations, expenses and supplier payable writes.
- One shared libSQL client per API instance, foreign-key enforcement on every runtime connection, startup environment validation, graceful shutdown, and separate liveness/readiness endpoints.
- Concurrency stress tests for stock deductions, POS checkout and cash drawer payouts; each asserts exact stock/cash invariants under simultaneous requests.
- Immutable sale, sale-line, payment, return, refund, goods-receipt and inventory-movement records.
- Supplier records and goods-receipt workflows with store-scoped receipt numbering, idempotency and atomic stock increases.
- Purchase order workflow: create multi-line draft orders, approve/cancel guarded states, record expected delivery date and notes, track ordered/received/outstanding quantities, and receive partial deliveries against approved orders with atomic inventory ledger updates and PO status progression.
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
- POS supports barcode-first scanning, customer association, stock-aware cart entry, split tender, server-authoritative pricing/tax, idempotent retry and printable receipts with cash received/change. Cash received is persisted with the tender allocation.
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
- A real Supabase project and production secrets still need to be configured; password recovery and email-delivered team invitations are not implemented.
- A shared pre-handler now authenticates every API route except liveness/readiness; verified identity is cached per request so route handlers do not repeat Supabase verification. Business/store context and permission checks remain explicit in route/service code, with representative tenant/store and role-denial integration tests.
- Purchase orders support draft, approval, partial receipts, received/cancelled status and stock posting from approved orders. Invoice-to-PO/receipt line-level three-way matching, supplier credits/debit notes, AP aging and supplier statement reconciliation remain open.
- No double-entry accounting, bank reconciliation, tax-deductible expense treatment or financial close.
- Inventory valuation (FIFO/weighted average), posted accounting COGS, statutory tax reporting and scheduled/custom report exports remain open. The BI report provides an explicitly labelled management estimate from sale-time unit-cost snapshots and a CSV export.
- No loyalty points, customer segmentation, marketing consent/preferences or PII retention/export workflows.
- No employee shifts, cashier-specific tills or shift handover workflow.
- Sale voids are implemented as immutable reversal records; exchanges, provider-side refunds, settlement reconciliation and refund approval workflows remain open.
- No automatic scheduled opening/closing, staff shift sessions, till assignment or cash adjustment approval workflow.
- Payment rows record tender/refund allocations and references only; they do not prove provider settlement.
- GST component splitting, statutory invoice compliance and tax treatment still require qualified domain validation.
- Inventory, checkout and cash-drawer concurrency stress tests exist. Physical stock count completion rejects stale snapshots when sales/receipts change stock during counting. Inter-store transfer atomicity/idempotency is covered. Offline synchronization and multi-counter conflict/reconciliation do not.
- Runtime startup validation, explicit production CORS origins, bounded request bodies/timeouts, safe unhandled-error responses and per-process rate limiting are implemented. Rate limits are not shared across API instances; a distributed limiter is required before horizontal scaling.
- Production secrets management, automated backups, restore drills, monitoring, alerting and deployment validation remain open.
- HTTP integration coverage currently proves authentication, tenant/store boundaries and role denial for representative routes; full workflow coverage across every module remains open.

## Product & catalogue management
- Product master supports normalized unique SKU, name/description, brand, optional 4/6/8-digit HSN code, base unit, selling/cost prices in paise, optional MRP (must not be below selling price), tax rate in basis points, category assignment and up to 20 unique barcodes per product.
- Category hierarchy supports create, rename, reparent, cycle prevention and soft deactivation; categories with active products or active children cannot be deactivated.
- Product activation/deactivation preserves historic records; product listing supports search, category filtering and inactive visibility.
- CSV import supports batches up to 200 rows with per-row success/error results; CSV export is available from the catalogue screen.
- Product/category mutations are permission-gated and audited; category/product/SKU/barcode references are business-scoped.

## Next vertical slices
1. Expand authenticated HTTP integration tests across all business modules, role combinations and selected-store memberships.
2. Consolidate business/store context resolution where route semantics allow, while retaining service-level permission checks and the shared authentication pre-handler.
3. Add invoice line matching, supplier credits/debit notes and supplier statement reconciliation.
4. Add exchanges, provider refund integration and payment settlement reconciliation.
5. Add employee shifts, cashier-specific tills, handovers and approval-controlled cash adjustments.
6. Add loyalty/CRM consent policy, COGS, inventory valuation and downloadable management reports.
7. Complete distributed rate limiting, secrets management, backup/restore, monitoring and deployment validation before live customer transactions.

Do not use this scaffold for live retail transactions until the remaining security, accounting, integration and operational controls are validated.


## Part 8 — Sales & customer management
- Expanded the existing customer CRM with editable profiles, contact/notes validation, soft archive and reactivation. Customer records are never hard-deleted, so historical sale references remain valid.
- Added a permission-gated customer update API; every profile/status change is audited. Business scoping is enforced on both reads and writes.
- Customer directory now supports archived-customer visibility, search by name/phone/email, order count and lifetime gross spend.
- Customer profiles expose lifetime order count, gross spend, refunds, net spend, average order value and last-purchase timestamp. These financial metrics are aggregated from authoritative sale and refund records rather than stored as mutable customer balances.
- Customer profiles show the latest 100 linked receipts and their return/refund records; lifetime metrics remain aggregated across all matching sales.
- POS customer association continues to validate active customers in the same business at checkout; anonymous checkout remains supported.
- Sales history, receipt details, partial returns, refund allocations and manager-authorized full voids continue to use immutable sale/return records and transactional stock/cash reconciliation.
- Added service tests for customer profile edits, email normalization, archive/reactivate lifecycle, archived listing visibility, missing-record handling and tenant-scoped history access.

### Part 8 boundaries
- Customer loyalty points, tiering, store credit/wallet, coupons/promotions, marketing campaign consent/preferences, automated SMS/WhatsApp/email messaging and customer-facing self-service portal are not included in this part.
- The customer profile receipt timeline is capped at the latest 100 receipts; aggregate lifetime metrics are not capped.
- Customer directory returns up to 250 records per query. Dedicated cursor pagination, duplicate-customer merge, household/company accounts and customer data export/erasure workflows remain future work.
- Sales list currently returns the latest 50 records for the selected store; advanced date/product/cashier/customer filters and CSV export remain future work.


## Part 9 — Finance & double-entry accounting
- Added a business-scoped chart of accounts with standard retail accounts for cash, bank/UPI clearing, inventory, input/output GST, accounts payable, owner capital, opening balances, sales, sales returns and operating expenses.
- Added an immutable double-entry general ledger. Journal entries require balanced debit/credit totals in integer paise, are store-scoped, idempotent, numbered, audited and cannot be edited or deleted; corrections use reversing entries.
- Added manual journal posting and reversal APIs, account listing, journal history, general ledger, trial balance, profit & loss and balance sheet endpoints.
- Automatically posts balanced journal entries in the same database transaction as store opening cash float, POS sales, customer returns/voids, operating expenses, supplier invoices and supplier invoice payments.
- Customer returns store a proportional tax component per original sale line; the related refund journal reduces output GST payable and sales revenue separately.
- Cash/UPI/card/bank tender is posted to cash-on-hand or bank/UPI clearing accounts. These clearing accounts are accounting control balances, not proof of bank/provider settlement.
- Accounting reports are generated from posted ledger lines; no AI-generated figures or mutable aggregate balances are used.
- Boundaries requiring qualified accounting/tax review: GST invoice-level input-tax capture and HSN/rate reconciliation, credit notes/debit notes, TDS, statutory GST returns, e-invoice/e-way bill, bank/payment-provider settlement matching, inventory valuation and COGS, fiscal-period locks/year-end closing, multi-currency and audit export. Supplier invoice total is currently posted to inventory asset as a gross amount because invoice-line tax breakdown is not captured.
- Finance remains a management ledger, not a certified statutory accounting/tax filing system. Do not use it for statutory filing or live financial close until the listed controls and professional validation are completed.


## Part 10 — Staff & team management
- Expanded team membership into a staff directory with employee code, phone, job title, employment type, start date and internal notes. Staff records are scoped to the business membership; employee codes are case-insensitively unique within a business.
- Added audited role reassignment and store-access reassignment. Store assignments are validated against active stores in the same business and replaced transactionally.
- Added suspend/reactivate lifecycle for active staff. Suspended memberships immediately lose business access; removed memberships remain irreversible, and owner membership is protected from staff-level changes.
- Staff profile, role, store and status mutations are permission-gated, business-scoped and audited. Personal data is minimized; no payroll or bank details are stored.
- Added migration `0018_staff_profiles.sql` and automated tests for profile validation, role/store reassignment, access denial after suspension, reactivation and owner protection.

### Part 10 boundaries
- Employee attendance, shifts/rosters, cashier till assignment and handover, payroll, leave, biometric devices, statutory HR compliance and custom role/permission designer remain separate future slices. Existing fixed system roles are reassigned but their permission matrix is not edited by this module.


## Part 11 — Reports & business intelligence
- Added a business intelligence API with date-range validation (maximum 366 days), current-store or all-accessible-store scope, and store membership enforcement. Store-local time zones determine date boundaries and trend buckets.
- Sales analytics: transaction count, gross sales, refunds, net sales, discounts, tax collected/refunded, net revenue excluding tax and average basket value.
- Management margin estimate: sale-time unit-cost snapshot COGS, restocked-return cost reversal, estimated gross profit/margin and estimated operating contribution after recorded expenses. Explicitly not statutory profit or posted accounting COGS.
- Performance analysis: daily sales trend, payment-method collected/refunded mix, top products by net sales, identified/repeat/anonymous customer activity and per-store comparisons.
- Operations intelligence: current stock snapshot, low-stock/out-of-stock counts, open purchase-order remaining value and current supplier invoice outstanding balances.
- Added Reports & BI navigation and dashboard page with date/scope filters, KPI cards, trend visualization, product/store tables, inventory/purchasing indicators and CSV export.
- Added tests for two-store aggregation, selected-store scope, sales/cost/expense calculations, stock snapshot, date-range limit and permission denial.
- No new database migration; reports are read models over existing transactional ledgers.

### Part 11 boundaries
- Historical inventory valuation and stock-at-period-end are not available; inventory indicators are current snapshots.
- Estimated gross profit uses sale-time product cost snapshots; no FIFO/weighted-average valuation, posted COGS, or statutory P&L replacement.
- Supplier invoice outstanding is a current snapshot, while purchase orders are filtered by creation date.
- Forecasting, anomaly detection, custom report builder, scheduled email delivery, dashboards with saved widgets and analytical warehouse/TiDB remain future work.


## Part 12 — AI intelligence & controlled agents
- Added a permission-gated AI agent analysis endpoint, `POST /ai/agents/run`, using the same tenant/store authorization and date-range validation as Reports & BI.
- Added deterministic specialist agents: inventory guardian (out-of-stock and reorder thresholds), margin analyst (negative estimated product margin), sales quality (elevated refund ratio), procurement watch (open purchase orders) and business health (negative estimated operating contribution).
- Findings are prioritized by severity and include stable finding IDs, evidence, plain-language explanation and a recommended next step. Results are grounded in existing operational report read models; no model-generated financial or stock figures are accepted.
- Added an AI Intelligence workspace with date/store-scope controls, agent execution, severity summary, evidence and recommendation cards.
- Agents are recommendation-only in this release. They execute zero mutations; inventory, price, payment, accounting, tax and customer data cannot be changed by the agent path. Future execution requires a separate approval workflow, role checks, idempotency and audit events.
- Added automated coverage for negative-margin detection, authorization and the no-side-effects contract. No new migration or external model-provider credential is required.

### Part 12 boundaries
- This is a deterministic, explainable agent foundation, not a connected LLM chat assistant. No external AI provider is called; free-form natural-language Q&A, forecasting/model training, memory, scheduled autonomous runs and approval-backed action execution remain future work.
- Margin/operating contribution alerts inherit Part 11's management-estimate caveat and are not statutory accounting outputs.


## Part 13 — SaaS platform & subscriptions
- Added a database-backed SaaS plan catalogue (Starter, Growth and Scale), configurable limits and feature flags. Starter is ₹499/month billed annually: ₹5,988 for 12 paid months with 13 months of access. Growth is ₹1,499/month and Scale is ₹3,999/month; both are sales-assisted.
- Growth retains a one-time 14-day trial per business. New businesses and existing unpaid Starter subscriptions are marked expired until a Growth trial or paid Starter activation is confirmed; trial expiry returns the business to expired Starter rather than granting indefinite free access.
- Added annual billing metadata (billing interval, annual total, paid months and access months) and a migration that updates existing plan catalogue rows and expires unpaid Starter subscriptions.
- Added owner/admin-only plan activation requests, including a Starter annual activation request, request history and immutable audit events. Requests do not activate a paid plan or collect money.
- Added subscription invoice and payment record schema for future verified gateway integration; no payment is marked successful by the application without a provider-confirmed integration.
- Added SaaS APIs for plan catalogue, subscription/usage overview, invoices, trial, plan requests, cancellation and reactivation.
- Added Starter/Growth/Scale usage quotas and backend capacity checks for stores, products and team seats. Business-scoped API routes now enforce active/trialing subscription status; trial and scheduled-period expiry are enforced on subsequent business requests.
- Updated Subscription & Billing workspace to show approved annual/monthly prices, the 13-month Starter offer and expired-access state.
- Payment gateway checkout, signed provider webhooks, automated invoice generation/tax calculation, dunning and platform operator approval console remain unconfigured; paid plan requests are queued rather than activated automatically.

## Part 14 — Hardware & external integrations
- Added store-scoped hardware device registry for barcode scanners, receipt printers, cash drawers, weighing scales, customer displays, payment terminals and label printers.
- Device connection modes include keyboard wedge, browser/OS printing, local bridge, serial, USB, network and vendor SDK.
- Added high-entropy one-time device pairing tokens. Only SHA-256 hashes are stored; authenticated device heartbeat updates connection state. Device pairing can be revoked by disabling/retiring the device.
- Added business-scoped external provider connection catalogue for payments, accounting, ecommerce, logistics and messaging, with provider/account references, non-secret settings and audited lifecycle status.
- Added integrations.manage permission for owner/admin/manager; API access is business/store scoped and every configuration mutation is audited.
- Added Hardware & Integrations UI with device registration, pairing, enable/disable/retire, provider records and hardware compatibility guidance.
- Credential-like settings keys are rejected. Provider connection cannot be marked connected without a provider-specific verified adapter.
- Browser HID barcode scanner support remains keyboard input; browser/OS print is the safe baseline. Direct ESC/POS, drawer kick, scale protocols and terminal SDKs require trusted local/vendor adapters.

### Part 14 boundaries
- No vendor credentials, payment gateway, accounting sync, ecommerce sync, logistics booking, WhatsApp messaging, signed webhook processing or provider-specific OAuth flows are activated. The provider catalogue is a configuration registry, not a live connector.
- No generic hardware discovery, raw ESC/POS/local bridge daemon, serial scale reader, customer-display transport or payment-terminal command channel is shipped. Hardware online state confirms heartbeat only, not device function.
- Production rollout still needs vendor-specific adapter implementations, secret-manager references, webhook signature verification, sandbox certification, retry/idempotency policies and device compatibility testing.


## Part 15 — Reliability, security & operations
- Fixed the production migration runner's SQL filename matcher and added an integration test that executes the actual compiled runner against a fresh libSQL database, asserts every migration is recorded and representative final tables exist, then reruns it to prove replay safety.
- Hardened API logging with redaction for bearer authorization, cookies, device pairing headers and response cookies. Added request-ID response correlation, Permissions-Policy, Cross-Origin-Resource-Policy, X-Permitted-Cross-Domain-Policies and DNS-prefetch controls; production responses add HSTS for HTTPS deployments.
- Extended HTTP tests to assert security headers and production HSTS behavior.
- Added an operational runbook covering liveness vs readiness, graceful shutdown, deployment sequencing, least-privilege/security controls, migration discipline, backup/restore drills, monitoring, incident response and release gates.
- Existing controls retained: server-side Supabase token verification, verified-email gate, tenant/store membership authorization, RBAC, audited mutations, bounded payloads/timeouts, explicit CORS, generic error responses, health/readiness endpoints and SIGINT/SIGTERM graceful shutdown.

### Part 15 validation
- CI run [51526589175](https://github.com/intellimarketsai/first-saas-business/actions/runs/51526589175) passed on `074dbc1ffd58437b58696c4b75a7607f4819ce6b`.
- TypeScript typecheck and frontend/backend builds passed.
- All 55 API/database tests passed (55 passed, 0 failed), including the new migration-runner replay-safety integration test and HTTP security-header checks.
- Turso/libSQL migration step passed after the runner correction.

### Part 15 boundaries
- Production hosting, TLS/WAF, secret-manager provisioning, distributed rate limiting, automated backup/PITR configuration, restore drills, monitoring/alerting, SIEM/on-call and approved RPO/RTO are infrastructure/operator tasks and are not provisioned by repository code.
- Rate limiting remains in-memory per API process. HSTS assumes HTTPS is enforced by the production ingress.
- Readiness checks database reachability only; it does not verify Supabase, all modules or provider adapters.
- The product remains unsuitable for live retail transactions until production configuration, backups/restore, monitoring, offline/multi-counter controls, payment/provider certification and domain-specific finance/tax validation are complete.


## Part 16 — Customer onboarding, store setup and go-live
- Added business profile metadata (business type, legal name, phone, email and GSTIN) with owner/admin validation and audit logging.
- Added business-scoped setup progress persistence and readiness API with live checks for business profile, store, catalogue, opening/purchase stock movements, suppliers, customers, team and registered hardware.
- Added guided Store Setup UI, business profile form, progress indicator, setup workflow links and go-live safety checklist.
- Newly provisioned owners are routed to Store Setup; the workspace navigation includes the setup page.
- Existing CSV catalogue import/export and existing retail modules are reused.
- POS smoke test and finance review are currently owner attestations, not machine-verified readiness checks.
- Remaining: unified import job centre with preview/rollback, dedicated opening-balance workflow, more complete tax/receipt configuration, automated POS smoke test and browser E2E coverage.

## Part 17 — Razorpay recurring subscription billing
- Added server-side Razorpay subscription creation using server-configured plan IDs and hosted authorisation URLs.
- Added Test/Live credential-mode guardrails and server-only plan ID environment variables.
- Added raw-body JSON preservation, HMAC-SHA256 webhook signature verification, event-ID idempotency and durable webhook event records.
- Only a verified subscription.charged event activates paid entitlements; mandate authentication/activation alone does not grant paid access.
- Added local payment/receipt record creation, plan/period activation, Starter first-period 13-month access, provider-side cancellation and a bounded three-day past-due grace period.
- Growth trial can set up a future-start recurring mandate so the first paid cycle begins after the existing 14-day trial.
- Remaining before production: configured Test Mode account certification; tax-compliant subscription invoices; settlement and bank reconciliation; refund/dispute handling; dunning notifications; webhook replay/operator console; active plan changes; operational alerting and recovery runbooks.
- Razorpay Test Mode and Live merchant setup still require account-owner action. Live billing must remain disabled until end-to-end certification.
