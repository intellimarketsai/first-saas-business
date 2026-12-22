# ADR 0001: Cloud SaaS deployment and tenant boundary

- **Status:** Accepted. Initial database implementation is a shared PostgreSQL database with business-scoped rows; see [ADR 0002](0002-postgresql-and-drizzle.md).
- **Date:** 2026-12-22
- **Decision owners:** Product and engineering

## Context

The product is a multi-customer retail operating system. A customer should be able to create an account, register a business, configure stores and staff, then use the product through a web browser. The application is hosted and operated by us. Customers should not need a dedicated server or a bespoke software installation to get started.

The system must prevent one customer's users from reading or changing another customer's business data. A business may operate more than one physical store or branch.

## Decisions

### 1. Cloud-hosted, browser-first SaaS

- The primary application is a cloud-hosted web application.
- Users sign in through a browser on supported computers and tablets.
- The first POS experience targets existing customer hardware and standard browser capabilities.
- We will test actual barcode scanners, receipt printers, cash drawers and payment devices before claiming compatibility.
- A local desktop agent, Electron/Tauri application, advanced offline mode and device-specific bridges are deferred until customer workflows demonstrate a need.

### 2. Business is the tenant boundary

- A **business** is the tenant and owns its commercial data.
- A business may contain multiple **stores** (branches/locations).
- A user may be a member of one or more businesses, with an explicit membership and role in each.
- Store-level access is an additional scope within a business; it does not create a separate customer tenant.
- A business owner is not automatically an owner of another business just because the same email/user identity is used.

This is the logical access boundary. It does **not** yet decide whether tenants share a physical database or receive separate databases.

### 3. Tenant identity is established by the server

- Authentication establishes the user identity.
- The server resolves the active business from a verified membership/session context.
- Every business-owned read and write must be scoped to that resolved business.
- A business_id, store_id, role or permission sent by the browser is untrusted input and must never grant access by itself.
- Store-scoped operations must additionally verify that the selected store belongs to the active business and is within the user's permitted store scope.
- Background jobs, exports, scheduled tasks and integrations must carry an explicit, validated business context and apply the same checks.

### 4. Business provisioning

The intended onboarding sequence is:

1. User creates an account and verifies control of the email address.
2. User creates a business workspace.
3. The system creates the initial owner membership atomically with the business.
4. The owner creates one or more stores.
5. The owner invites staff and assigns roles and store scopes.
6. Subscription and billing status are attached to the business, not inferred from a client-side screen.
7. Staff sign in and receive only the business/store permissions granted to them.

Payment-provider callbacks and subscription changes must be verified server-side. A browser redirect or client-side success message is not proof of payment.

## Required security invariants

- No cross-business access, including through guessed IDs, search, exports, reports, file URLs or background jobs.
- Membership and permission checks happen on the server for every protected operation.
- Business-owned records carry tenant ownership, directly or through a rigorously enforced parent relationship.
- Database constraints should reinforce tenant boundaries where supported (for example, composite unique keys and tenant-aware foreign keys).
- Critical writes use transactions and auditable actor/context metadata.
- Tests must include negative cases: user A cannot read, update, delete, export or reference user B's business/store records.
- Logs must not leak credentials, payment secrets or unnecessary customer data.
- Account deletion, subscription cancellation and data-retention behavior must be explicit; cancellation must not silently erase business records.

## Open decisions

- Whether measured growth, regulatory or backup/restore needs eventually justify separate databases for selected tenants.
- Final authentication/session provider and credential policy.
- Subscription provider, plans, taxes and invoicing behavior.
- Data residency, backup/restore and retention requirements.
- Offline storage and synchronization protocol.
- Exact browser/peripheral compatibility matrix.

The database topology will be chosen after a proof of concept compares operational complexity, isolation, backup/restore, migrations, cost and transaction behavior. Do not assume one database per physical store.

## Consequences

This direction supports self-service SaaS onboarding and multiple branches per customer. It also makes tenant context a mandatory part of API design, repository methods, tests, audit events and asynchronous jobs. The web UI alone cannot enforce isolation.