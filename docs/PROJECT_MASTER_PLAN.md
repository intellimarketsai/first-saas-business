# Project Master Plan — AI-Powered Business Operating System

**Repository:** intellimarketsai/first-saas-business  
**Working product description:** AI-Powered Business Operating System (AI-BOS)  
**Document status:** Living project plan — implementation foundation underway  
**Last updated:** 2026-12-23

> This document is the working source of truth for what we intend to build, why we are building it, how we will research it, which technologies are under consideration, how the system should be designed, and in what order we will execute the work.
>
> Distinguish three things throughout this plan: confirmed direction, proposed design, and open decision requiring validation. A technology appearing here does not mean it has already been implemented or production-tested.

---

## 1. Executive Summary

We intend to build an integrated software platform for operating retail businesses, initially focusing on supermarkets, grocery stores and departmental stores.

The product will include its own POS and connected business-management modules. A shared business data model will connect sales, inventory, purchasing, suppliers, finances, customers, reporting, AI intelligence and workflow automation.

The long-term ambition is an AI-powered Business Operating System: a system that does not merely store transactions, but helps an owner understand the business, identify issues, plan actions and progressively delegate routine work to controlled software agents.

The system must remain reliable even when AI is unavailable. Billing, stock movements, payment records, tax calculations and accounting rules must be handled by deterministic, tested application logic.

**Product in one sentence:** Our own POS and business-management platform, connected through one business data model and enhanced by controlled AI intelligence and workflow automation.

## 2. Vision, Mission and Product Boundaries

### 2.1 Vision
Build a dependable operating platform through which a business owner can monitor and manage the important parts of a retail business from one system, with AI progressively assisting and automating routine operations.

### 2.2 Mission
Start with a real, narrow retail workflow; understand it deeply; build a reliable product that solves meaningful operational problems; validate it with real users; then expand modules and customer segments based on evidence.

### 2.3 What we are building
- Our own POS application and core transaction engine.
- Inventory, purchasing, supplier, finance, CRM and reporting modules.
- Shared identity, permissions, tenant and store model.
- AI services that use controlled application tools.
- A workflow engine for deterministic automation and approvals.
- Integrations with third-party hardware and external services.

### 2.4 What we are not building initially
- Not an AI wrapper over another vendor's POS.
- Not a hardware manufacturing company.
- Not a full bank, payment processor or regulated fintech institution.
- Not a microservices platform on day one.
- Not an autonomous system allowed to make unrestricted financial decisions.
- Not a universal ERP for every industry in the first release.

Hardware should be sourced through tested third-party devices and partners where practical. The core product, software, workflows and intellectual property remain ours.

Fintech capabilities may be explored as a future extension only after legal, regulatory, risk and partnership analysis. E-commerce and industrial automation remain possible later directions, not initial MVP scope.

## 3. Target Market and Initial Customer Discovery

### 3.1 Initial segment
- Independent supermarkets
- Grocery stores
- Departmental stores
- Small and mid-sized multi-counter retailers
- Potential later expansion to multi-branch retail businesses

### 3.2 Initial research opportunity
Namaste Vihar Supermarket is a nearby supermarket that currently uses Udyama POS. It may be possible to observe the actual workflow and interview the owner or staff.

This is an opportunity for discovery only. It is not yet a signed customer, confirmed pilot, partnership or purchase commitment.

### 3.3 Research objectives
We need to understand:
1. How the store opens a billing counter and starts a shift.
2. How products are created, edited and priced.
3. How barcode scanning and product search work.
4. How billing, discounts, taxes and invoice printing work.
5. How returns, cancellations and exchanges are recorded.
6. How cash, UPI, card and other payment modes are handled.
7. How stock is reduced after sales and corrected after errors.
8. How purchase orders and goods receiving are managed.
9. How supplier invoices, balances and payments are tracked.
10. How batch, expiry and damaged goods are handled, if relevant.
11. Which reports the owner actually uses and how often.
12. What data can be exported and in what format.
13. Which hardware devices are connected and how.
14. What happens when internet connectivity is lost.
15. How multiple counters and staff accounts work.
16. Which permissions and approval controls exist.
17. Which tasks still require notebooks, spreadsheets, WhatsApp or manual calculations.
18. What the owner finds slow, confusing, unreliable or expensive.
19. What would make the owner consider switching to another system.
20. What migration, training and support would be required.

### 3.4 Competitor research rules
Udyama POS is the incumbent system at the research location. We must inspect its actual installed version and configuration where the owner permits.

Public product descriptions are useful for preparing questions, but they do not prove which features are enabled in this store. Do not claim that Udyama or any competitor lacks a feature without evidence.

Record observations in a structured comparison:
- Workflow
- Current method
- Existing software capability
- Pain point / workaround
- Business impact
- Desired outcome
- Evidence/source
- Priority
- Must-have or differentiator

### 3.5 Customer discovery deliverables
- Store workflow map
- Staff/owner interview notes (with permission)
- Current software capability matrix
- Hardware and peripheral inventory
- Pain-point register ranked by impact
- Data migration/export assessment
- MVP requirements
- Pilot success criteria

Do not collect customer personal data, credentials, financial records or screenshots without explicit permission. Use anonymised sample data for design and development wherever possible.

## 4. Product Strategy and Differentiation

We will not compete solely by reducing subscription price by a small amount. A retailer already using a working POS will not switch without a clear benefit and acceptable migration risk.

Potential differentiation hypotheses to validate — not promises or confirmed gaps:
- A genuinely connected view of sales, stock, purchasing, supplier dues and cash flow.
- Actionable owner insights rather than only static reports.
- Reliable low-connectivity/offline billing with transparent sync status.
- Better purchase and replenishment recommendations.
- Clear product-level profitability and dead-stock visibility.
- Easier workflows and lower training burden for staff.
- AI that can answer business questions using verified records.
- Safe, auditable automation for routine tasks.
- Hardware flexibility and tested compatibility with common devices.
- Better onboarding, data migration and support.

Every differentiator must be tested against customer pain, willingness to pay, implementation cost and competitor capability.

## 5. Product Architecture Overview

The application is organised as modules sharing a common domain model and security layer.

### 5.1 POS and Sales Management
- Product lookup by barcode, SKU or search
- Fast cart and checkout workflow
- Quantity, price, discount and tax handling
- Invoice generation and printing
- Cash, UPI, card and other payment records
- Split payments where required
- Returns, exchanges, voids and cancellations with permissions
- Sales history and reprint
- Cashier shifts and cash drawer reconciliation
- Multiple counters and concurrent users
- Offline sale capture with safe synchronisation

### 5.2 Inventory Management
- Product catalogue, categories, units and variants
- Barcode/SKU mapping
- Stock-on-hand and stock movement ledger
- Goods received and sales deductions
- Adjustments, damage, expiry and shrinkage
- Batch/lot and expiry tracking where needed
- Low-stock and reorder thresholds
- Dead/slow-moving stock
- Stock valuation using an explicitly selected costing method
- Stock counts and reconciliation
- Transfer between stores/locations if supported

### 5.3 Purchase and Supplier Management
- Supplier profiles and contacts
- Purchase orders
- Goods-received notes
- Supplier purchase invoices
- Purchase price history
- Supplier returns and debit/credit adjustments
- Supplier balances, due dates and payment records
- Suggested reorder quantities
- Approval workflow for purchase orders

### 5.4 Finance and Accounting
- Sales and expense records
- Cash and bank accounts
- Payment collection and settlement tracking
- Customer receivables and supplier payables
- Cash/bank reconciliation support
- Profit and loss views
- Cash-flow views
- Tax/GST data and reconciliation support
- Journal/ledger architecture where required
- Period closing and audit history

Accounting and GST workflows require domain review and testing against applicable Indian rules. Do not market the product as legally compliant or a substitute for professional review until verified.

### 5.5 CRM
- Customer profiles
- Customer purchase history
- Credit/dues, subject to business policy
- Loyalty and rewards
- Customer segmentation
- Consent-aware communication records
- Customer support/complaint history where useful

### 5.6 Business Intelligence and Analytics
- Sales by day, hour, product, category and cashier
- Gross margin and profitability views
- Inventory ageing and stock movement
- Purchase and supplier performance
- Expenses and cash flow
- Returns, discounts and shrinkage analysis
- Forecasts with confidence/assumption visibility
- Owner dashboards and scheduled reports

### 5.7 AI Intelligence Engine
- Natural-language business Q&A
- Explain metrics with links to source records
- Detect unusual sales, margin or stock patterns
- Demand and replenishment forecasting
- Supplier and purchase recommendations
- Cash-flow and operational alerts
- Generate summaries and draft reports
- Controlled agents for selected workflows

### 5.8 Workflow Automation Engine
- Event triggers
- Schedules and timers
- Conditions and filters
- Actions using approved application services
- Human approval steps
- Retries, idempotency and failure handling
- Execution logs and audit trail
- Pause, resume and disable controls

### 5.9 User and Access Management
- Authentication and session management
- Business, store and counter membership
- Roles and granular permissions
- User invitation and deactivation
- MFA where appropriate
- Audit logs
- Access reviews and session revocation

### 5.10 Integrations and Hardware Connectivity
- Barcode scanners
- Thermal/A4 printers
- Cash drawers
- Weighing scales where required
- POS terminals and supported peripherals
- Payment gateway/UPI integrations where permitted
- Accounting, banking and other external systems
- APIs, webhooks and import/export

Device support must be tested against exact models, operating systems, drivers, connection types and deployment modes. Do not promise universal plug-and-play compatibility.

## 6. User Types and Experience Design

The interface must be simple for non-technical users. Different roles need different levels of detail.

**Cashier**
- Fast billing screen, large clear controls and barcode-first interaction.
- Minimal navigation and clear payment/print status.
- Clear offline/sync status and permission-aware return/void actions.

**Store Manager**
- Stock, purchase and supplier workflows.
- Shift and counter overview.
- Exceptions, approvals and daily operational reports.

**Business Owner**
- Concise dashboard for sales, margin, stock, dues and cash position.
- Important alerts and recommended actions.
- Natural-language questions and approval inbox.

**Platform Administrator**
- Tenant and user administration.
- Subscription/configuration and integration health.
- Security/audit monitoring and controlled support tools.

### UX principles
- Reduce clicks for frequent tasks.
- Make primary actions obvious.
- Support keyboard and barcode workflows.
- Provide clear validation and error recovery.
- Never hide whether a transaction is saved, pending or synced.
- Avoid showing complex accounting concepts to cashiers.
- Design for common desktop/tablet POS layouts and test actual screen sizes.
- Use accessible contrast, readable typography and predictable navigation.

### Design workflow
1. Observe the real workflow.
2. Write user stories and acceptance criteria.
3. Map task flows.
4. Create low-fidelity wireframes in Figma/FigJam.
5. Build a clickable prototype.
6. Test with representative users.
7. Revise before implementing production UI.
8. Maintain shared components; add Storybook when the component library grows.

## 7. Proposed Technology Stack

The stack is a working proposal. Each critical component must pass a proof of concept before it becomes a firm architecture decision.

| Layer | Proposed technology | Intended role | Status |
|---|---|---|---|
| Language | TypeScript | Main frontend and core API | Preferred |
| Web UI | React + Next.js | Owner/manager/admin application | Proposed |
| Styling | Tailwind CSS | Styling | Proposed |
| UI components | shadcn/ui | Reusable components | Proposed |
| Core API | Fastify + TypeScript | Authoritative business operations | Selected for the modular-monolith API |
| AI/analytics | Python | AI orchestration, analysis and ML workers | Proposed |
| Python API | FastAPI | Separate Python service if useful | Optional |
| Primary DB | Turso/libSQL | Initial operational application data for the first small-customer cohort | Selected; validate transactions, concurrency, backup/restore and limits |
| ORM | Drizzle ORM + Drizzle Kit | TypeScript schema/migrations | Selected for initial implementation |
| Python DB layer | SQLAlchemy + Alembic | Python-owned schemas/services only | Optional |
| Local data | SQLite/local-first DB | Offline POS | Requires prototype |
| Sync | Turso Sync or validated alternative | Push/pull local changes | Separate offline proof of concept; not selected yet |
| Cache/queue | Redis | Cache, locks or jobs if needed | Later |
| Worker | Lightweight worker initially | Background tasks | To decide |
| Analytics | SQL summaries initially; TiDB optional | Heavy analytics if justified | Not MVP dependency |
| Data analysis | Pandas | Data preparation/analysis | Proposed |
| ML | Scikit-learn | Initial baseline models | Later |
| Mobile | React Native | Mobile workflows if validated | Future |
| Desktop | Browser/PWA, Electron or Tauri | POS shell/peripheral access | Decision pending |
| E2E testing | Playwright | Browser workflows | Proposed |
| Python tests | Pytest | Python services | Proposed |
| CI | GitHub Actions | Automated checks | Proposed |
| Containers | Docker | Reproducible environments | Proposed |
| Design | Figma/FigJam | UX and flows | Proposed |
| Component docs | Storybook | UI catalogue | Optional |
| Frontend hosting | Vercel or alternative | Next.js hosting | Evaluate |
| API/worker hosting | Render or alternative | Backend and workers | Evaluate |
| Object storage | Cloudflare R2 or alternative | Exports and attachments | Evaluate |

### 7.1 Backend ownership rule
Avoid implementing the same business rules twice.

Preferred split:
- TypeScript core API owns authoritative business operations, permissions, transaction boundaries and domain rules.
- Python owns AI/analytics/ML workloads and calls approved APIs or narrowly scoped data interfaces.
- If a Python service must write data, define explicit ownership and contracts.

An all-Python core backend remains possible, but one canonical backend must be selected before substantial implementation.

### 7.2 Modular monolith first
Start with one deployable core application and well-separated modules: identity/tenancy, catalog, POS/sales, inventory, purchasing, finance, CRM, reporting and automation. Use internal interfaces and extract services only when scale, reliability, team ownership or deployment requirements justify it.

## 8. Database and Data Architecture

### 8.1 Primary database requirements
The primary database must support transactional correctness, constraints/indexes, concurrent cashier operations, safe migrations, backups/restore, tenant isolation, offline synchronisation, monitoring and data portability.

Turso/libSQL is selected as the initial operational database for the first small-customer cohort. Use Drizzle ORM/Drizzle Kit for schema and migrations. Benchmark realistic POS writes, concurrent counters, transaction boundaries, migrations, backup/restore and recovery before live retail use. Turso Sync/local SQLite offline behaviour remains a separate proof of concept; hosted Turso alone does not establish safe offline multi-counter operation.

### 8.2 Tenant model — initial decision
The **business** is the logical tenant. A business may contain multiple physical stores/branches. The initial implementation uses one shared Turso/libSQL database with business-scoped rows and tenant-aware foreign keys. A database per business may be reconsidered only if measured isolation, regulatory, backup/restore or scaling requirements justify the operational overhead. A database per physical store is not the default because it complicates shared catalogues, transfers and consolidated reporting.

### 8.3 Platform/master data
In the initial shared-database design, the same Turso/libSQL database contains the application user profile, business registry, store registry, membership, role/permission and audit foundations. Supabase Auth remains authoritative for credentials, email verification and sessions. Platform-only administration must remain separated by explicit permissions and service boundaries.

Do not store raw database access tokens in ordinary application tables. Use a secrets manager/KMS where available, encrypt sensitive material, restrict access and rotate credentials.

### 8.4 Tenant-owned business data
A tenant database may contain products/categories, barcode mappings, sales/line items, payments, returns/refunds, stock movements/balances, purchase orders, goods receipts, suppliers/invoices, customers, expenses, financial records, tax data and automation records.

Define schema ownership, indexes, constraints and retention policy per module.

### 8.5 Financial and quantity precision
- Store currency values as integer paise wherever practical.
- Do not use binary floating-point for money.
- Define precision for unit quantities, rates, percentages, tax calculations and foreign currency if ever required.
- Define rounding mode and rounding point for each calculation.
- Store currency code even if the initial market is INR.
- Make calculations deterministic and covered by tests.

### 8.6 Transaction integrity
A completed sale may need to persist sale header/lines, payments, stock movements, derived stock balances, accounting effects and actor/counter/device/timestamps consistently.

Use database constraints, unique transaction IDs, idempotency keys, append-only stock/financial movements where appropriate, reversal records, audit logs and retry-safe operations. If one transaction cannot span components, use an explicit outbox/event workflow with idempotent consumers.

### 8.7 Timestamps and files
- Store timestamps in UTC and display in the business/store timezone.
- Store timezone explicitly per business/store.
- Keep large binary files out of the transactional database.
- Store file metadata and object-storage keys/URLs with access controls.
- Define retention/deletion rules for invoices, exports and attachments.

### 8.8 Analytics strategy
Start with indexed queries and summary tables such as daily sales summaries. Do not add a second database before a measured workload requires it.

Potential later analytics store: TiDB Cloud or another suitable platform. Validate current pricing, quotas, region, data transfer and operational complexity at adoption time. Pricing pages can differ or change; account dashboard and contract govern actual limits.

## 9. Offline-First POS and Synchronisation

Offline billing is a core requirement to investigate, not a feature assumed to be solved by choosing a local database.

### 9.1 Expected workflow
1. POS device has a local database.
2. Product catalogue and required configuration are available locally.
3. Cashier can create a sale during an internet outage, subject to offline policy.
4. Each local transaction receives a globally unique ID and idempotency key.
5. Device records pending changes and sync state.
6. When connectivity returns, client pushes/pulls changes.
7. Server validates permissions, schema version, transaction integrity and conflicts.
8. Client receives accepted/rejected/conflicted status.
9. UI shows pending, synced or action-required state.

### 9.2 Turso Sync evaluation
Turso documentation distinguishes current Turso Sync workflows from older Embedded Replicas concepts. For a new local read/write plus push/pull design, evaluate Turso Database + Turso Sync directly. Do not assume older Embedded Replicas behaviour is identical.

Proof of concept must verify supported SDK/runtime, local writes while disconnected, push/pull, conflict reporting/resolution, schema migration, crash recovery, large pending queues, authentication/device identity, multi-counter concurrency and data revocation.

If requirements are not met, evaluate another local-first/sync architecture.

### 9.3 Stock conflict example
Two disconnected counters may both believe the last unit is available and sell it. A sync engine cannot prevent this business conflict by itself.

Possible policies:
- Permit offline sales but flag negative stock for reconciliation.
- Reserve limited offline stock per counter/device.
- Restrict offline sale of scarce/high-value items.
- Require online validation for selected products/actions.
- Display last-known stock time and confidence.

The store's operating policy must decide which approach is acceptable.

### 9.4 Offline payment limitations
A locally recorded payment is not necessarily a verified online payment. Payment confirmation, central cross-store checks and some gateway operations may require connectivity. The UI must distinguish recorded, pending and confirmed payment states.

## 10. AI Intelligence and Agent Architecture

### 10.1 Core principle
AI is an assistant and controlled operator, not the source of truth. It must not invent stock balances, totals, tax liabilities or payment status. It must obtain facts from authorised application tools and present source/time context.

### 10.2 Architecture
1. User asks a question or requests an action.
2. AI layer identifies intent and required data.
3. Permission-aware tool gateway checks user, tenant, store and action scope.
4. Domain API performs validated reads or prepares a command.
5. Sensitive actions enter approval workflow.
6. Authorised command executes through deterministic business logic.
7. Result is logged and returned.
8. Audit trail records actor, request, tool, parameters, approval and outcome.

Never expose unrestricted raw database access to an LLM.

### 10.3 Autonomy levels

| Level | Capability | Example |
|---|---|---|
| 0 | Observe | Read approved sales and stock metrics |
| 1 | Explain | Explain why sales or margin changed |
| 2 | Recommend | Suggest a reorder quantity |
| 3 | Prepare | Draft a purchase order |
| 4 | Approval | Ask manager/owner to approve |
| 5 | Execute authorised action | Submit an approved order through an integration |
| 6 | Bounded automation | Run a predefined low-risk rule within limits |

Not every action should reach Level 6. Risk classification, financial limits, permissions and auditability govern autonomy.

### 10.4 AI safety and reliability
- Tool allowlists and typed schemas
- Server-side permission checks on every action
- Input and business-rule validation
- Tenant boundary enforcement
- Prompt-injection-resistant handling of imported text/documents
- No secrets in prompts or logs
- Approval for sensitive actions
- Rate and spend limits
- Traceable tool calls and outcomes
- Human override and emergency disable
- Graceful operation when model/API is unavailable
- Evaluation set for accuracy and unsafe-action testing

### 10.5 AI/ML roadmap
Start with useful deterministic analytics and baseline forecasts. Use Pandas for analysis and scikit-learn for simple models when sufficient clean historical data exists. Do not introduce complex ML before data quality, evaluation and operational value are demonstrated.

## 11. Workflow Automation Engine

The automation engine should be deterministic even if AI helps create or explain workflows.

Components:
- Trigger: event, schedule or manual request
- Conditions: business rules and filters
- Action: approved application command or integration
- Approval: required human decision
- Execution record: status, timestamps, actor and result
- Retry policy: bounded, safe and idempotent
- Failure path: alert, pause or manual resolution

Potential workflows:
- Notify manager when an item reaches reorder threshold.
- Prepare a draft purchase order for approval.
- Send a daily sales summary to an authorised owner.
- Alert when unusual discounts or returns occur.
- Remind staff about supplier dues.
- Flag products approaching expiry where expiry data exists.

Prevent loops, repeated purchases, duplicate messages and duplicate financial effects. Every workflow needs limits, idempotency and a disable switch.

## 12. Hardware and External Integrations

### 12.1 Hardware strategy
We do not plan to manufacture POS hardware initially. Use third-party hardware and partnerships where suitable while owning the software experience and integration layer.

### 12.2 Device categories to test
- USB/Bluetooth/network barcode scanners
- Thermal receipt printers
- A4 invoice printers
- Cash drawers
- Weighing scales
- Customer displays
- Payment terminals, where integration is supported

### 12.3 Compatibility test matrix
For each device record manufacturer/exact model, firmware, OS/version, connection type, driver/protocol, print/scan behaviour, offline behaviour, error recovery, supported deployment mode, test result and known limitations.

### 12.4 External integrations
Potential integrations include payment providers, accounting tools, messaging services, banking data sources and supplier systems. Each requires API, commercial, security, consent and legal review. Never store payment credentials or bank secrets without a reviewed secure design.

## 13. Security, Privacy and Compliance

Security must be designed from the beginning.

**Identity and access**
- Secure password hashing using a modern algorithm.
- Secure session lifecycle and revocation.
- MFA for privileged roles where practical.
- Role-based and resource-level permissions.
- Least privilege for employees, services and AI tools.
- Tenant/store/action scope on every request.

**Data protection**
- HTTPS/TLS in transit.
- Encryption at rest through infrastructure/provider controls.
- Secrets manager/KMS where available.
- Credential rotation and revocation.
- Avoid sensitive data in logs.
- Protected backups.
- Data export/deletion policies and retention schedules.

**Application security**
- Input validation and output encoding.
- Parameterised queries/ORM safety.
- CSRF/XSS/SSRF and injection threat review where applicable.
- Rate limiting and abuse monitoring.
- Dependency/container scanning.
- Secure file upload/download.
- Audit trails for privileged actions.
- Incident response and recovery procedures.

**Financial and regulatory review**
- GST/tax calculations and reporting require qualified domain review.
- Privacy and personal-data handling must be reviewed against applicable Indian law.
- Payment integrations must use authorised providers and comply with their rules.
- Future lending, wallet, banking or fintech products require separate regulatory analysis before development or marketing.

This document is not legal, tax or security certification.

## 14. Development Method and Repository Workflow

### 14.1 Work cycle
For each feature:
1. Define the user problem.
2. Collect evidence and requirements.
3. Write user stories and acceptance criteria.
4. Identify data model and permissions.
5. Document API and transaction behaviour.
6. Design the user flow.
7. Implement a small vertical slice.
8. Add unit, integration and end-to-end tests.
9. Review security, failure and offline behaviour.
10. Test with representative users.
11. Document the result and known limitations.
12. Release behind a controlled rollout.

### 14.2 Git workflow
- Keep main releasable.
- Use short-lived feature branches.
- Use descriptive commits.
- Open pull requests for meaningful changes.
- Run automated checks before merging.
- Never commit secrets, customer data, credentials or production exports.
- Use environment variables and secret storage for configuration.
- Keep an environment example file with placeholder names only.
- Review dependencies and licenses.

### 14.3 Suggested repository structure

    first-saas-business/
    ├── README.md
    ├── docs/
    │   ├── PROJECT_MASTER_PLAN.md
    │   ├── PRODUCT_REQUIREMENTS.md
    │   ├── CUSTOMER_DISCOVERY.md
    │   ├── COMPETITOR_RESEARCH.md
    │   ├── UX_AND_DESIGN.md
    │   ├── SYSTEM_ARCHITECTURE.md
    │   ├── DATA_MODEL.md
    │   ├── API_CONTRACTS.md
    │   ├── OFFLINE_SYNC_DESIGN.md
    │   ├── AI_AGENT_DESIGN.md
    │   ├── SECURITY_AND_PRIVACY.md
    │   ├── TEST_STRATEGY.md
    │   ├── DEPLOYMENT_AND_OPERATIONS.md
    │   ├── DECISIONS/
    │   │   └── ADR-0001-template.md
    │   └── research/
    ├── apps/
    │   ├── web/
    │   └── pos/
    ├── services/
    │   └── ai/
    ├── packages/
    │   ├── domain/
    │   ├── database/
    │   ├── api-client/
    │   └── ui/
    ├── tests/
    ├── infra/
    └── .github/
        └── workflows/

This is a target structure, not a claim that these directories already exist. Add folders when implementation begins.

### 14.4 Architecture Decision Records (ADRs)
For major decisions record context/problem, options, decision, reasons/trade-offs, risks, date/status and conditions for reconsideration.

Use ADRs for backend ownership, tenant database strategy, offline sync, desktop runtime, hosting and analytics architecture.

## 15. Testing and Quality Strategy

**Unit tests**
- Money and tax calculations
- Discounts and rounding
- Stock movement rules
- Permission checks
- Pricing and validation
- Idempotency logic

**Integration tests**
- Sale transaction and stock deduction
- Payment allocation
- Returns and reversals
- Purchase receiving and supplier balances
- Database migrations
- Tenant isolation
- Background job retries

**End-to-end tests**
- Cashier completes a sale
- Receipt prints
- Return/refund with permission
- Manager receives stock
- Owner views daily summary
- User without permission is blocked
- Offline sale and subsequent sync
- Conflicted sync requires visible resolution

**Non-functional tests**
- Concurrent counters
- Slow or lost network
- Device disconnect/reconnect
- Crash recovery
- Backup restore
- Performance with realistic catalogue/transaction volumes
- Accessibility and usability
- Security and dependency review

Financial test cases must reconcile against independently calculated expected results. Never use AI output as the expected value for accounting tests.

## 16. Deployment and Operations

### Environments
- Local development
- Automated test/CI
- Staging
- Production

Keep credentials separate. Production data must not be copied into development without an approved anonymisation process.

### Operational requirements
- Health checks
- Structured logs with sensitive data redacted
- Error tracking
- Metrics for latency, failures, queue depth and sync lag
- Database backup schedule
- Restore drills
- Migration plan and rollback strategy
- Alerts for failed jobs and sync conflicts
- Incident response runbook
- Controlled release and rollback

Vercel and Render are candidates, not fixed commitments. Evaluate database connectivity, workers, persistent storage, region, latency, pricing, limits, backups, networking and operational control.

Free tiers are suitable for experiments only when limits and reliability are understood. Do not design production continuity around a free quota. Recheck pricing and quotas at implementation time.

## 17. Development Roadmap

Phases are ordered by dependency. Assign dates and durations only after scope and capacity are understood.

### Phase 0 — Discovery and product specification
- Study target retailers and current workflows.
- Inspect Udyama POS at the research store with permission.
- Document pain points and competitor capabilities.
- Identify must-have workflows and differentiators.
- Define MVP and acceptance criteria.
- Decide pilot success metrics.

**Exit gate:** Evidence-backed MVP scope and workflow specification.

### Phase 1 — Technical proof of concepts and foundation
- Confirm core backend ownership.
- Use Turso/libSQL + Drizzle for the initial operational backend; validate concurrent POS transactions, migrations and backup/restore.
- Keep Turso Sync/local SQLite as a separate offline proof of concept; test conflict handling before choosing an offline topology.
- Use business-level tenancy with multiple stores per business and server-derived authorization.
- Validate composite foreign-key constraints and enforce tenant authorization through verified identity, membership and permission checks on every server-side business operation. SQLite does not provide PostgreSQL-style row-level security.
- Create repository standards and CI.
- Define initial domain model and security boundaries.
- Create UX prototype.

**Exit gate:** Architecture decisions supported by working prototypes and recorded trade-offs.

### Phase 2 — Core retail MVP
- Authentication and roles
- Business/store setup
- Product catalogue
- POS cart and checkout
- Invoice and receipt
- Payment recording
- Sales history
- Stock movement ledger
- Basic inventory view
- Purchase and goods receiving
- Supplier records
- Basic reports

**Exit gate:** A representative store can complete daily core workflows reliably in a controlled pilot.

### Phase 3 — Offline readiness and operational hardening
- Local data
- Offline sale queue
- Sync status and recovery
- Conflict detection/resolution
- Multi-counter concurrency tests
- Device compatibility tests
- Backup and restore
- Performance and usability fixes

**Exit gate:** Offline policy is documented and tested under realistic failure scenarios.

### Phase 4 — Finance and customer workflows
- Expense tracking
- Cash/bank views
- Receivables/payables
- Supplier dues
- Customer profiles and history
- Tax/GST workflows after domain validation
- Reconciliation and audit reports

**Exit gate:** Financial records reconcile and sensitive actions are permission-controlled.

### Phase 5 — Business intelligence
- Owner dashboard
- Sales and margin analysis
- Inventory ageing
- Supplier performance
- Cash-flow summaries
- Scheduled reports
- Data quality checks

**Exit gate:** Reports are traceable to source transactions and verified against test data.

### Phase 6 — AI intelligence
- Permission-aware read tools
- Business Q&A
- Metric explanations
- Anomaly alerts
- Forecast prototypes
- Recommendations with assumptions
- AI evaluation and audit trail

**Exit gate:** AI responses are grounded in verified data and failures do not compromise core operations.

### Phase 7 — Workflow automation
- Trigger/condition/action engine
- Approval inbox
- Execution logs
- Retry/idempotency
- Low-risk automations
- Limits and emergency disable

**Exit gate:** Automation is observable, reversible where possible and safe under duplicate/retry conditions.

### Phase 8 — Pilot, launch and scale
- Onboard pilot businesses
- Import/migrate data with validation
- Train staff
- Measure reliability and adoption
- Collect feedback
- Resolve critical defects
- Define support and pricing
- Gradual commercial release
- Expand to more stores and branches based on evidence

**Exit gate:** Pilot success metrics, support readiness, security review and operational runbooks are satisfactory.

## 18. MVP Scope Control

The first release should solve a small number of workflows exceptionally well. Avoid building every long-term module before validating the core.

Likely MVP:
- Business/store and user setup
- Product catalogue
- Fast POS billing
- Invoice/receipt
- Payment recording
- Sales history
- Inventory movements and stock view
- Purchase receiving
- Supplier basics
- Essential reports

Likely later:
- Advanced accounting
- Full CRM/loyalty
- Complex multi-branch consolidation
- Predictive ML
- Autonomous agents
- Broad integrations
- Mobile app
- Advanced automation

Final MVP scope must be based on customer discovery.

## 19. Risks and Mitigations

| Risk | Why it matters | Mitigation |
|---|---|---|
| Weak product-market fit | Retailers may not switch | Interview users, observe workflows, validate willingness to pay |
| Incorrect assumptions about incumbent POS | Builds non-differentiating features | Inspect actual installed workflows and evidence |
| Offline sync conflicts | Duplicate sales or inconsistent stock | Prototype, idempotency, stock ledger and explicit conflict policy |
| Financial calculation errors | Monetary and compliance impact | Deterministic logic, precision rules, independent reconciliation tests |
| Over-complex architecture | Slows delivery and raises cost | Modular monolith, add services only when justified |
| Database-per-store complexity | Migrations and cross-store reports become difficult | Decide tenant boundary early; automate provisioning/migrations |
| Hardware incompatibility | Billing/printing interruptions | Exact device test matrix and supported-device list |
| AI hallucination or unsafe action | Wrong decisions or financial loss | Controlled tools, permissions, approvals and audit logs |
| Data breach | Customer and business harm | Least privilege, encryption, secure secrets and incident response |
| Free-tier dependency | Limits or pricing may change | Recheck plans and maintain scale/migration options |
| Poor adoption | Staff may avoid product | Simple UX, training, onboarding and support |
| Scope creep | MVP never ships | Phase gates and evidence-based prioritisation |

## 20. Open Decisions Register

These decisions are not yet final:
1. Product brand/name and domain.
2. Exact first customer segment and MVP workflows.
3. Core backend framework and API conventions.
4. TypeScript-only core vs all-Python core (one must own business logic).
5. Offline runtime and sync implementation; Turso Sync/local SQLite remain candidates.
6. Whether measured regulatory, isolation or operational needs justify dedicated databases for selected tenants.
7. Conflict policy for multiple disconnected counters.
8. Web/PWA vs Electron vs Tauri POS runtime.
9. Hardware models to support first.
10. Hosting provider and production region.
11. Backup, retention and disaster recovery requirements.
12. Payment integration provider and supported payment states.
13. GST/accounting scope and expert validation.
14. Pricing, onboarding and support model.
15. Pilot success metrics and commercial readiness criteria.

Record final decisions in ADRs and update this document when the direction changes.

## 21. Immediate Next Actions

Perform the next work in this order:
1. Arrange a permission-based workflow discussion at Namaste Vihar Supermarket.
2. Observe the existing Udyama POS in actual use.
3. Create a workflow-by-workflow capability and pain-point matrix.
4. List hardware devices and exact model numbers.
5. Identify the top three operational problems with measurable impact.
6. Interview the owner and at least one cashier/manager if possible.
7. Convert evidence into product requirements and user stories.
8. Define MVP boundaries and pilot success metrics.
9. Build clickable POS and owner-dashboard prototypes in Figma.
10. Run technical proofs of concept for database transactions and offline sync.
11. Record architecture decisions before implementing the foundation.
12. Start the first vertical slice only after requirements and acceptance criteria are clear.

## 22. Definition of Done

A feature is not complete merely because its screen exists.

A feature is done when:
- Its user problem and acceptance criteria are documented.
- Permissions and tenant boundaries are enforced server-side.
- Business rules are implemented in authoritative backend logic.
- Data integrity and failure cases are handled.
- Relevant unit/integration/E2E tests pass.
- Offline behaviour is defined where applicable.
- Audit requirements are met.
- UX has been tested with representative users.
- Documentation and known limitations are updated.
- The change is reviewed and merged through the repository workflow.

## 23. Guiding Principles

1. Customer evidence before assumptions.
2. Reliability before AI sophistication.
3. Our own POS and core software.
4. One canonical source of truth for business data.
5. Deterministic calculations for money, tax and stock.
6. Offline support designed and tested, not assumed.
7. Human approval for sensitive operations.
8. Modular monolith before microservices.
9. Security and auditability from day one.
10. Simple interfaces for real store staff.
11. Meaningful differentiation, not price-only competition.
12. Build in phases; validate before expanding.

---

**Document maintenance:** Update this plan when product scope, architecture, technology, security policy or roadmap changes. For major technical choices, create an Architecture Decision Record rather than silently changing the direction.
