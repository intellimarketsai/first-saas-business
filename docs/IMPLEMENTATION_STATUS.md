# Implementation Status

**Branch:** `feat/identity-business-foundation`  
**Status:** Initial application shell and API service scaffolded; not production-ready.

## Repository strategy

- Keep the no-API product demonstration in `demo/` unchanged.
- Build the real application separately under `apps/`.
- Keep one authoritative TypeScript backend for business operations.
- Keep AI/analytics as a later, separately bounded capability.
- Start as a modular monolith; do not introduce microservices prematurely.

## Implemented in this foundation slice

- pnpm workspace
- Next.js responsive web application shell
- Fastify TypeScript API service with app/server separation
- API health endpoint at `GET /health`
- Node test-runner smoke test for the API health endpoint
- GitHub Actions workflow configured for typecheck, build, PostgreSQL migrations and database integration tests
- Environment template with no secrets
- Basic TypeScript build/typecheck scripts

## Not yet implemented or validated

- Authentication and session management
- Business provisioning HTTP endpoint and authentication/session management
- Live database provisioning and migration execution (schema, SQL migration and CI database test are added; CI result is pending)
- Product catalogue and stock ledger
- POS sales, payments, invoices and returns
- Offline-first storage and synchronisation
- Hardware integrations
- Financial/accounting workflows
- AI and automation

These are not omitted accidentally. Authentication, authorization and a live database migration must be validated before business data is written.

## Decisions recorded

- Cloud-hosted, browser-first SaaS is the initial deployment direction.
- The tenant boundary is the business; multiple stores/branches belong to one business.
- Tenant identity must be resolved and enforced server-side. Client-supplied IDs are never authorization.
- Initial database direction is a shared PostgreSQL database with business-scoped rows; separate databases per tenant remain a future option only if measured requirements justify them.
- Hardware bridges, desktop apps and advanced offline sync are deferred until validated requirements justify them.

See [ADR 0001](adr/0001-cloud-saas-and-tenant-boundary.md) and [SaaS onboarding and access model](SAAS_ONBOARDING_AND_ACCESS.md).

## Database foundation added on feat/identity-business-foundation

- PostgreSQL selected as the initial authoritative transactional database; see [ADR 0002](adr/0002-postgresql-and-drizzle.md).
- Drizzle schema and a versioned initial SQL migration added for identity, tenant, store, role/permission, membership store scope and audit foundations.
- A PostgreSQL connection factory, Drizzle migration commands and Docker-based local database are configured.
- Atomic business workspace provisioning service creates the business, initial store, active owner membership and audit event in one transaction.
- Business context resolver verifies active membership, business/store ownership and store-level access; role permissions are resolved server-side.
- CI is configured to run the PostgreSQL migration and tests for tenant-aware constraints and business provisioning. Its result is pending.

## Next vertical slice

1. Run the PostgreSQL concurrency, transaction, migration and backup/restore proof of concept before live retail use.
2. Implement secure signup/login and atomic business + owner membership provisioning.
3. Enforce server-derived tenant context and role/store authorization in the API.
5. Add negative integration tests proving cross-business reads and writes are rejected.
6. Implement product catalogue CRUD using the tenant-scoped data-access layer.
7. Implement a sale command that atomically records sale lines, payment state and stock movements, with idempotency.
8. Add unit, integration and browser tests before adding more modules.

## Safety note

Do not use this scaffold for live retail transactions. It has no persistence, authentication, authorisation, backups, accounting controls or production deployment configuration.
