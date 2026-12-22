# AI-Powered Business Operating System (AI-BOS)

> An integrated, AI-powered operating system for running and managing retail businesses — starting with supermarkets and grocery stores.

## What We Are Building

We are building our own business software platform: a complete POS and business-management system with an intelligence and automation layer.

The product will record business operations, connect workflows, help owners understand what is happening, recommend decisions, and progressively automate routine work under defined permissions and approvals.

This is not an AI chatbot connected to another vendor's POS, and not merely an AI add-on. We intend to build and own the core POS, application, business logic, data model, and AI/automation capabilities.

## The Problem We Want to Solve

Retailers often use disconnected tools, manual processes, spreadsheets, or POS products that record transactions without providing a connected view of the business. We want to connect:

- Billing and sales
- Stock and inventory
- Purchasing and suppliers
- Business finances and accounting workflows
- Customer relationships
- Reports and business intelligence
- AI-assisted insights and forecasting
- Rules-based workflow automation

The product must be reliable for daily operations, fast at the billing counter, understandable to non-technical staff, and useful to owners.

## Product Modules

1. **POS & Sales Management** — barcode/product lookup, fast billing, invoices, taxes, discounts, returns, payment records, sales history, multiple counters and staff.
2. **Inventory Management** — product catalogue, stock movements, batches/expiry where relevant, low-stock alerts, dead-stock visibility and stock valuation.
3. **Purchase & Supplier Management** — suppliers, purchase orders, goods received, purchase invoices, supplier balances/dues and purchase-price history.
4. **Finance & Accounting** — sales and expense records, cash/bank tracking, receivables/payables, reconciliation support, profit and loss, cash-flow views and GST-related records.
5. **CRM** — customer profiles, purchase history, credit records, loyalty and customer communication workflows.
6. **Business Intelligence & Analytics** — sales, margins, inventory, expenses, supplier performance, cash flow and operational dashboards.
7. **AI Intelligence Engine** — business-data Q&A, explanations, anomaly detection, forecasts and recommendations.
8. **Workflow Automation Engine** — scheduled and event-triggered workflows, approvals, execution history and failure handling.
9. **User & Access Management** — roles, permissions, store-level access, authentication and audit trails.
10. **Integrations & Hardware Connectivity** — printers, barcode scanners, cash drawers, payment systems and external software integrations.

## AI and Automation Philosophy

AI must not become the source of truth for money, stock, tax or accounting calculations. Validated backend services and database transactions remain authoritative.

AI will use controlled tools and permission checks. The intended autonomy model is progressive: observe and explain; recommend; prepare an action; request approval; execute explicitly authorised actions; and automate predefined low-risk tasks with monitoring and audit logs.

Sensitive actions — such as refunds, financial transfers, account changes or high-value purchasing — require appropriate approval controls.

## Initial Market and Validation

The first target segment is small and mid-sized retail businesses, beginning with supermarkets, grocery stores and departmental stores.

Namaste Vihar Supermarket currently uses Udyama POS and may provide an opportunity for workflow research. This is a research opportunity, not a confirmed customer or committed pilot.

We will study actual billing, inventory, purchasing, supplier, reporting, hardware, offline and staff workflows. We will not assume a competitor lacks features without checking the installed product and configuration.

Our differentiation must solve a meaningful operational problem and justify switching. Competing only by being marginally cheaper is not the strategy.

## Technology Direction

The current proposed direction, subject to proof-of-concept testing:

- **Frontend:** TypeScript, React, Next.js, Tailwind CSS, shadcn/ui
- **Core API:** TypeScript API layer with authoritative business logic
- **AI and analytics:** Python; FastAPI only where a separate service boundary is useful
- **Authentication:** Supabase Auth; credentials, email verification and sessions remain in Supabase
- **Primary operational database:** shared Turso/libSQL database with business-scoped rows for the initial customer cohort
- **ORM/migrations:** Drizzle ORM/Drizzle Kit with libSQL migrations
- **Analytics:** initial reports from Turso; TiDB deferred until a separate analytical read model is justified
- **Offline POS:** local-first architecture remains a separate proof of concept; do not assume cloud Turso alone solves offline billing or multi-counter conflict handling
- **Cache/background jobs:** Redis and workers when justified; keep the first prototype simple
- **Data/ML:** Pandas and scikit-learn for initial analysis and baseline models
- **Mobile:** React Native when a validated use case requires it
- **Desktop POS:** evaluate browser/PWA, Electron or Tauri based on peripheral and offline requirements
- **Testing:** Playwright, Pytest and appropriate TypeScript tests
- **Delivery:** Git/GitHub, Docker where useful, GitHub Actions
- **Design:** Figma/FigJam; Storybook when the component system warrants it
- **Hosting candidates:** Vercel for suitable frontend workloads; Render or another evaluated provider for APIs/workers
- **Object storage candidates:** Cloudflare R2 or another provider after evaluating cost, durability and compliance

Provider plans, free-tier quotas, regions and compatibility can change. Verify current terms and test actual workloads before production use.

## Development Principles

- Start with customer discovery and workflow mapping, not code.
- Build a modular monolith first; do not introduce microservices prematurely.
- Build our own POS and core software rather than depending on a third-party POS.
- Keep the cashier experience fast, simple and resilient.
- Treat offline operation and synchronisation as explicit engineering problems.
- Use auditable stock movements and financial records.
- Store money using integer paise or a defined fixed-precision representation; define rounding rules for taxes, quantities and rates.
- Use database transactions and idempotency for critical operations.
- Enforce tenant isolation, role-based access and least privilege.
- Keep AI tool access restricted, validated and auditable.
- Test with real users and devices before claiming compatibility.
- Document decisions, assumptions, risks and changes.

## Project Status

**Current stage: Migrating the identity/tenant foundation to Supabase Auth + Turso/libSQL; not production-ready.**

The `feat/turso-supabase-foundation` branch is the active migration path. It replaces the PostgreSQL-specific foundation with Supabase Auth for identity and Turso/libSQL + Drizzle for operational data. Business provisioning, tenant authorization, retail transactions, offline behavior, backups and production deployment still require implementation and validation.

This repository is the source of truth for product definition, technical decisions, project planning and implementation documentation. The product is not represented as production-ready.

See [docs/PROJECT_MASTER_PLAN.md](docs/PROJECT_MASTER_PLAN.md) for the detailed plan, architecture, development sequence, validation checklist and operating process.

## Guiding Rule

Build a dependable business system first. Add intelligence and autonomy on top of trustworthy business data and controlled operations — never at the expense of correctness.


## Interactive MVP Demonstration

A no-backend, no-external-API prototype is available in [`demo/index.html`](demo/index.html). It uses a fictional supermarket, Northstar Mart, to demonstrate connected POS, inventory, purchases, customers, reports and a guided product walkthrough.

- Open `demo/index.html` in a modern browser.
- Changes are stored in browser localStorage.
- The Business Desk uses local rule-based calculations; it does not call an AI API.
- This is a product demonstration, not production software.

See [`demo/README.md`](demo/README.md) for usage instructions and limitations.
