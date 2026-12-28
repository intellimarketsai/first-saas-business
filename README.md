# AI-BOS — AI-Powered Business Operating System

<p align="center">
  <strong>One connected workspace to run, understand and improve a retail business.</strong>
  <br />
  Built for supermarkets, grocery stores and growing multi-store retailers.
</p>

<p align="center">
  <a href="#what-is-ai-bos">What it is</a> ·
  <a href="#product-capabilities">Product capabilities</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#try-the-demo">Try the demo</a> ·
  <a href="#developer-setup">Developer setup</a> ·
  <a href="#project-status">Project status</a>
</p>

---

## What is AI-BOS?

**AI-BOS is a retail Business Operating System: a single platform designed to connect the daily work of a store.**

A supermarket does not run on billing alone. It has products to maintain, stock to count, suppliers to pay, staff to manage, customers to serve, cash to reconcile and decisions to make. When each activity lives in a separate tool or spreadsheet, owners lose the full picture.

AI-BOS brings these workflows together:

- **Sell:** barcode-first point of sale, checkout, receipts, split tenders and returns.
- **Stock:** product catalogue, inventory balances, stock movements, counts, transfers and reorder controls.
- **Buy:** suppliers, purchase orders, goods receipts, supplier invoices and payables.
- **Manage money:** cash operations, expenses, double-entry journals and management reports.
- **Know the business:** sales, customer, inventory, purchasing and business-intelligence views.
- **Coordinate people:** team membership, roles, permissions and store access.
- **Improve decisions:** explainable business insights and controlled recommendations.

The goal is not to bolt a chatbot onto someone else's POS. The goal is to build and own the core retail application, operational workflows, business rules and data foundation—with intelligence added on top of dependable records.

> **Product principle:** the system of record must be correct before the system becomes intelligent. AI does not decide the authoritative stock quantity, sale price, tax calculation, payment status or accounting balance.

## Who it is for

AI-BOS is being developed for:

- Independent supermarkets and grocery stores.
- Departmental and convenience stores.
- Retailers moving from disconnected spreadsheets and standalone billing tools.
- Owners who need visibility across sales, stock, purchasing, cash and store performance.
- Businesses that may grow from one outlet to multiple stores and need consistent access controls.

The initial product direction is small and mid-sized retail. The first pilot workflow is being shaped around a single-store supermarket; multi-store foundations exist, but rollout must be validated with real store teams and devices.

## The retail workflow, connected

```text
PRODUCT CATALOGUE
       │
       ▼
 POS & SALES ───────────────► CUSTOMER HISTORY
       │
       ├──► STOCK MOVEMENTS & INVENTORY BALANCES
       │
       ├──► PAYMENT TENDERS & CASH DRAWER
       │
       └──► SALES ACCOUNTING JOURNALS
                    │
PURCHASES            │
   │                 │
   ▼                 ▼
SUPPLIERS ──► GOODS RECEIPT ──► INVENTORY / GRNI
   │                              │
   ▼                              ▼
SUPPLIER INVOICE & PAYABLES ──► ACCOUNTING LEDGER
                                      │
                                      ▼
                           REPORTS & BUSINESS INTELLIGENCE
                                      │
                                      ▼
                         EXPLAINABLE AI RECOMMENDATIONS
```

This is a conceptual workflow map. Individual integrations, accounting policies and operational controls have different readiness levels; see [Project status](#project-status) and the linked design documents.

## Product capabilities

### 1. Point of Sale (POS) & sales

A cashier-focused checkout experience designed around quick product entry and reliable transaction handling.

- Barcode-first product lookup and cart entry.
- Server-authoritative product prices and tax calculation.
- Line discounts and split payment allocations.
- Cash received, change due and cash drawer reconciliation.
- Static QR / UPI tender recording with an optional transaction reference (UTR).
- Store-scoped receipt numbering and idempotent checkout retries.
- Sales history and receipt details.
- Partial returns, refund allocations and manager-authorized full-sale voids.
- Printable receipts and customer association at checkout.

**Important boundary:** POS is currently online-only. Recording a cash, UPI or card tender is not the same as verifying gateway authorization or settlement. Offline billing, multi-counter synchronization, payment-terminal certification and provider-side refund/settlement reconciliation are not production-certified.

### 2. Product catalogue & inventory

A controlled product master and auditable stock ledger.

- Product categories and hierarchical category management.
- Product name, SKU, brand, description, base unit, HSN field, selling price, cost price, MRP and tax-rate configuration.
- Multiple barcodes per product and business-scoped SKU/barcode uniqueness.
- CSV product import/export with row-level results.
- Store-level stock balances and movement history.
- Stocktake/cycle-count drafts, variance review and stale-count protection.
- Low-stock thresholds, reorder suggestions and out-of-stock visibility.
- Atomic inter-store transfers with paired movement records and idempotent retries.
- Opening stock and inventory adjustment accounting workflows.

**Quantity and money precision:** inventory quantities use integer millionths of a base unit (micros); monetary values use integer paise. Stock movements are the auditable record, while balances are maintained transactionally.

### 3. Purchasing & supplier management

A purchasing workflow that connects planned orders to received goods and supplier liabilities.

- Supplier directory and supplier-scoped purchasing records.
- Purchase orders with draft, approval, partial receipt, received and cancelled states.
- Multiple product lines at the API level, expected delivery date and notes.
- Partial goods receipt against approved orders.
- Over-receipt protection and received/outstanding quantity tracking.
- Supplier invoices, partial/full payment allocations and outstanding payable balances.
- Goods-receipt/invoice clearing through GRNI and purchase-price variance accounting.

**Current boundary:** invoice-to-PO/receipt line-level three-way matching, supplier credit/debit notes, supplier statement reconciliation and AP ageing are not complete.

### 4. Finance & double-entry accounting

An operational management ledger built around balanced, auditable journals.

- Retail chart of accounts, including cash, bank/UPI clearing, inventory, GST control, payables, opening balance/equity, revenue, expense and variance accounts.
- Balanced debit/credit journals in integer paise.
- Transactional posting for supported sales, returns/voids, expenses, supplier invoices/payments and inventory valuation events.
- Journal numbering, idempotency and audit events.
- Immutable posted journals; corrections use reversal entries rather than editing history.
- Account listing, journal history, general ledger, trial balance, profit & loss and balance sheet views.
- Inventory opening-balance, shrinkage/write-off, stock-count variance and GRNI clearing entries.

**Accounting boundary:** this is a management-ledger foundation, not a certified statutory accounting or tax-filing product. GST invoice-level treatment, statutory returns, HSN/rate reconciliation, e-invoicing/e-way bills, TDS, credit/debit notes, bank/provider settlement reconciliation and financial close require further implementation and qualified accountant review.

#### Pilot inventory costing policy

The initial single-store pilot uses the product's current cost price as a **sale-time cost snapshot**, stored in integer paise. Explicit movement-cost overrides are supported. Historical sale costs are not rewritten when the product master changes.

Per-store weighted-average cost (WAC) is deferred until every receipt, sale, return/restock, supplier return, transfer, stock count and opening-balance workflow can reconcile through one valuation layer. This avoids introducing a partially implemented second source of inventory value.

Read [Inventory Costing and Accounting Policy](docs/INVENTORY_COSTING_AND_ACCOUNTING_POLICY.md) before using inventory values for financial decisions.

### 5. Store operations & cash management

- Store-day opening and closing using the store's local timezone.
- Cash drawer opening float, sales, refunds, cash-in, cash-out, cash-drop and payout events.
- Expected-versus-counted closing cash and variance.
- Cash expenses and supplier cash payments reconciled with drawer activity.
- Weekly operating schedules and store status controls.

### 6. Customers & CRM foundation

- Business-scoped customer directory and customer profiles.
- Customer search and archived-customer visibility.
- POS customer association and purchase history.
- Lifetime order/spend/refund metrics derived from sales records.
- Profile edits, archive/reactivation and audit history.

Loyalty points, promotions, marketing consent/campaigns, customer self-service and automated messaging are not included yet.

### 7. Team, roles & access

- Business membership and role-based permissions.
- Selected-store access controls.
- Staff profile fields, employee code and job information.
- Role/store reassignment with audit events.
- Suspend/reactivate membership lifecycle.
- Owner protection and permission-gated team management.

Payroll, attendance, shifts, biometric systems and a custom role designer are separate future capabilities.

### 8. Reports & business intelligence

- Sales, refunds, discounts, tax and average-basket indicators.
- Daily sales trends and payment-method mix.
- Top products and customer activity.
- Store comparisons for stores the user is authorized to access.
- Current stock health, low-stock/out-of-stock indicators and purchasing/payables snapshots.
- CSV export for supported report views.

Some margin and COGS views are explicitly **management estimates** based on sale-time cost snapshots. They must not be treated as statutory profit or as a substitute for a fully reconciled inventory valuation ledger.

### 9. Explainable AI intelligence

The current AI foundation is deterministic and evidence-based. It includes specialist insight workflows for:

- Inventory health.
- Margin monitoring.
- Sales quality.
- Procurement watch.
- Overall business health.

Findings are designed to show severity, evidence and recommended next steps. The current agents are **recommendation-only**: they do not autonomously change stock, prices, payments, accounting, tax or customer records. A connected general-purpose LLM assistant, forecasting models and approval-backed autonomous execution are future work—not features to assume are live today.

### 10. SaaS subscriptions & platform foundation

The repository includes plan/entitlement logic, usage limits, subscription lifecycle handling and a Razorpay recurring-billing integration foundation with signed webhook verification and idempotent event handling.

Provider accounts, plan IDs, credentials, tax-compliant subscription invoices, settlement reconciliation, refunds/disputes, operational alerting and end-to-end merchant certification still require owner setup and testing. A plan request or mandate authorization alone must never be treated as proof of a successful payment.

### 11. Hardware & integrations foundation

The platform can register store devices such as barcode scanners, receipt printers, cash drawers, weighing scales, customer displays, payment terminals and label printers. It also has a provider-connection catalogue and device pairing/heartbeat foundations.

A registry entry does not mean a device or third-party provider is fully integrated. Physical compatibility, local hardware bridge software, vendor SDKs, OAuth adapters and provider-specific certification remain separate work.

## How it works

### Architecture

| Layer | Technology | Responsibility |
|---|---|---|
| Web application | Next.js, React, TypeScript | Authenticated store workspace and user interface |
| Core API | Fastify, TypeScript | Authoritative business rules and operational services |
| Parallel API runtime | Hono on Cloudflare Workers | Migrated runtime using the same domain services |
| Authentication | Supabase Auth | Identity verification, sessions and email/password authentication |
| Operational database | Turso / libSQL | Business, store and retail operational records |
| ORM and migrations | Drizzle ORM / Drizzle Kit | Typed database access and schema migration workflow |
| Testing | Node test runner, TypeScript, workerd smoke tests | Domain, database, migration and Worker validation |
| CI | GitHub Actions | Automated checks on repository changes |

The codebase follows a modular-monolith approach: business capabilities are separated into modules, while critical workflows share one authoritative backend and transaction boundaries. Fastify remains the existing API runtime; the Hono Worker is a parallel migration/cutover path. Do not assume production traffic has been switched to Cloudflare.

### Core engineering guarantees

- Business is the tenant; stores belong to a business.
- Server-verified identity and membership determine access. Client-supplied tenant IDs are not authorization.
- Business/store scope and role permissions are checked in protected workflows.
- Money is represented as integer paise; stock quantity as integer micros.
- Critical stock, sale, cash and accounting operations use database transactions.
- Idempotency protects supported retryable writes from duplicate posting.
- Inventory movements, sales, payments, returns and posted journals preserve auditable history.
- Accounting corrections use reversal records; historical records are not silently rewritten.
- AI recommendations do not replace validated business rules or authoritative ledgers.

## Try the demo

A no-backend interactive demonstration is included in [`demo/index.html`](demo/index.html).

It uses a fictional supermarket, **Northstar Mart**, to walk through connected POS, inventory, purchasing, customers, reports and a guided product experience.

1. Open `demo/index.html` in a modern browser.
2. Explore the sample store and its workflows.
3. Changes are stored in that browser's localStorage.

The demo uses local sample data and rule-based calculations. It does not connect to the API, a database, payment provider or an AI model. It is a product demonstration—not a live store environment.

See [Demo guide](demo/README.md).

## Developer setup

### Prerequisites

- Node.js 20 or newer.
- Corepack and pnpm 10.
- A Supabase project for authenticated application development.
- Local libSQL can be used for development; a Turso database is optional for local work.

### 1. Install dependencies

From the repository root:

```bash
corepack enable
pnpm install
```

### 2. Configure environment files

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

Fill in the Supabase URL and public anon key in both application environments. For local API development, keep the database URL as a local libSQL file URL unless you intentionally use a disposable remote development database.

**Never** put a Supabase service-role key, database auth token, Razorpay secret or other server credential in a `NEXT_PUBLIC_*` variable or commit it to Git.

### 3. Configure local origins and API URL

Typical local values:

- API `WEB_ORIGINS=http://localhost:3000`
- Web `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000`
- Web `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Configure the Supabase Auth redirect allow-list for your local web origin.

### 4. Apply migrations

```bash
pnpm --filter @ai-bos/api db:migrate
```

### 5. Start web and API

```bash
pnpm dev
```

By default, the web app runs at [http://localhost:3000](http://localhost:3000) and the Fastify API at [http://localhost:4000](http://localhost:4000).

Useful commands:

| Command | Purpose |
|---|---|
| `pnpm dev` | Start web and API together |
| `pnpm dev:web` | Start only the Next.js app |
| `pnpm dev:api` | Start only the Fastify API |
| `pnpm typecheck` | Type-check all workspaces |
| `pnpm build` | Build all workspaces |
| `pnpm test` | Run API/database tests |
| `pnpm --filter @ai-bos/api db:migrate` | Apply database migrations |
| `pnpm --filter @ai-bos/api worker:dry-run` | Validate the Cloudflare Worker bundle |
| `pnpm --filter @ai-bos/api worker:smoke` | Run local workerd smoke test |

For Worker staging, deployment variables and cutover steps, see the [Part 20 Cutover Runbook](docs/PART_20_CUTOVER_RUNBOOK.md).

## Repository map

```text
.
├── apps/
│   ├── api/                 # Fastify API, domain modules, DB, migrations, Hono Worker
│   └── web/                 # Next.js retail workspace
├── demo/                    # Standalone fictional-store interactive demo
├── docs/                    # Product, architecture, design and operations documentation
├── package.json             # pnpm workspace scripts
└── pnpm-workspace.yaml      # Workspace configuration
```

Useful documentation:

| Document | What it explains |
|---|---|
| [Project master plan](docs/PROJECT_MASTER_PLAN.md) | Product vision, scope, architecture and delivery plan |
| [Implementation status](docs/IMPLEMENTATION_STATUS.md) | Implemented capabilities and known gaps |
| [Inventory costing & accounting policy](docs/INVENTORY_COSTING_AND_ACCOUNTING_POLICY.md) | Pilot cost basis, journal rules and accounting caveats |
| [POS checkout design](docs/POS_CHECKOUT_DESIGN.md) | Checkout invariants and transaction design |
| [Sales returns design](docs/SALES_RETURNS_DESIGN.md) | Return, refund and void behavior |
| [Purchasing & receiving design](docs/PURCHASING_RECEIVING_DESIGN.md) | Purchase orders and goods receipt workflow |
| [Supplier payables design](docs/SUPPLIER_PAYABLES_DESIGN.md) | Supplier invoices, payments and balances |
| [Team access design](docs/TEAM_ACCESS_DESIGN.md) | Roles, permissions and store access |
| [Reports design](docs/REPORTS_DESIGN.md) | Reporting definitions and boundaries |
| [Reliability & security operations](docs/RELIABILITY_SECURITY_OPERATIONS.md) | Operational safeguards and release practices |
| [Part 20 cutover runbook](docs/PART_20_CUTOVER_RUNBOOK.md) | Staging, Worker cutover and rollback procedure |

## Project status

**Status: substantial application foundation implemented; staging and production validation remain outstanding.**

The repository has progressed beyond a static concept: it contains a working application foundation, retail domain services, database migrations, authenticated workspace, automated tests, a standalone demo and a parallel Cloudflare Worker migration path.

However, **this is not yet certified for live retail transactions or production financial close.** Code-level CI success does not prove real-world payment settlement, device compatibility, cloud configuration, restore readiness, statutory compliance or store-team usability.

### Implemented foundations

- Authenticated business/store workspace and onboarding.
- Product catalogue, barcode lookup and inventory ledger.
- POS checkout, split tenders, returns and voids.
- Suppliers, purchase orders, goods receipts and supplier payables.
- Store-day operations, cash drawer events and expenses.
- Customer CRM foundation and team access controls.
- Double-entry management ledger and accounting reports.
- Business intelligence dashboards and deterministic recommendation agents.
- SaaS subscription lifecycle and payment-provider integration foundations.
- Hardware registry, device pairing and integration catalogue.
- Fastify API plus parallel Hono/Cloudflare Worker route migration.
- Database migration runner, automated test suite and CI checks.

### Not production-ready / still requires validation

- Live Supabase, Turso, Cloudflare, Vercel and Razorpay account configuration.
- Staging deployment and end-to-end tests with real provider test credentials.
- Backup/restore drills, production monitoring, alerting and incident response.
- POS offline mode, multi-counter synchronization and conflict handling.
- Physical printer, scanner, weighing-scale, cash-drawer and payment-terminal certification.
- Payment gateway authorization, refunds and bank/provider settlement reconciliation.
- Full supplier invoice line matching, supplier credits/debit notes and AP ageing.
- Complete inventory valuation history, FIFO/WAC and approved historical COGS backfill.
- GST statutory reporting, tax-compliant invoices, e-invoicing/e-way bills and professional tax review.
- Payroll, staff shifts, loyalty, campaigns and advanced CRM.
- General LLM assistant, predictive forecasting and approval-backed autonomous actions.
- Legal review, final company/support details, privacy/data-retention review and production terms.

See [Implementation Status](docs/IMPLEMENTATION_STATUS.md) for the maintained engineering checklist. Do not use this repository as the sole basis for statutory, tax or financial reporting.

## Security and responsible use

- Keep secrets in a secret manager or local untracked environment files.
- Never commit credentials, customer production data or database exports.
- Use isolated development and staging projects; do not test destructive migrations on production.
- Verify tenant/store access and role behavior before enabling a new workflow.
- Use provider test mode until payment and webhook flows are certified.
- Back up data and test restoration before production cutover.
- Review accounting and tax policies with a qualified professional.
- Treat AI outputs as recommendations, not approvals or authoritative records.

## Contributing

Changes should preserve the platform's core invariants:

1. Enforce business and store authorization on the server.
2. Use integer paise for money and integer micros for inventory quantities.
3. Make critical writes transactional and retry-safe where applicable.
4. Preserve immutable operational and accounting history.
5. Add regression tests for success, validation failure, rollback and authorization boundaries.
6. Update implementation status and relevant design documentation when behavior or scope changes.
7. Never claim a provider, device or deployment is live until it has been tested in the target environment.

Before opening a pull request, run:

```bash
pnpm typecheck
pnpm build
pnpm test
pnpm --filter @ai-bos/api worker:dry-run
pnpm --filter @ai-bos/api worker:smoke
```

## Guiding principle

**Build a dependable business system first. Make every important number traceable. Add intelligence only where the underlying data, permissions and operational controls can support it.**

---

*AI-BOS is an actively developed product. Features, integrations and deployment readiness may change; use the linked implementation and operations documents for the latest engineering status.*
