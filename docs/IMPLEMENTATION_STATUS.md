# Implementation Status

**Branch:** `feat/production-foundation`  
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
- GitHub Actions workflow for typecheck, build and API test validation
- Environment template with no secrets
- Basic TypeScript build/typecheck scripts

## Deliberately not implemented yet

- Authentication and session management
- Business/tenant/store provisioning
- PostgreSQL schema and first SQL migration for users, businesses, stores, memberships, roles, permissions and audit events (added; not yet executed against a live database)
- Product catalogue and stock ledger
- POS sales, payments, invoices and returns
- Offline-first storage and synchronisation
- Hardware integrations
- Financial/accounting workflows
- AI and automation

These are not omitted accidentally. Database and tenant decisions require a recorded architecture decision and a working proof of concept before business data is written.

## Decisions recorded

- Cloud-hosted, browser-first SaaS is the initial deployment direction.
- The tenant boundary is the business; multiple stores/branches belong to one business.
- Tenant identity must be resolved and enforced server-side. Client-supplied IDs are never authorization.
- Physical database topology remains open pending a proof of concept; database-per-store is not assumed.
- Hardware bridges, desktop apps and advanced offline sync are deferred until validated requirements justify them.

See [ADR 0001](adr/0001-cloud-saas-and-tenant-boundary.md) and [SaaS onboarding and access model](SAAS_ONBOARDING_AND_ACCESS.md).

## Database foundation added on feat/identity-business-foundation

- PostgreSQL selected as the initial authoritative transactional database; see [ADR 0002](adr/0002-postgresql-and-drizzle.md).
- Drizzle schema and a versioned initial SQL migration added for identity, tenant, store, role/permission, membership store scope and audit foundations.
- A PostgreSQL connection factory and migration commands are configured. No live database has been provisioned and the migration has not yet been applied.

## Next vertical slice

1. Run the PostgreSQL concurrency, transaction, migration and backup/restore proof of concept before live retail use.
2. Implement secure signup/login and atomic business + owner membership provisioning.
3. Implement secure authentication/session handling and atomic business/owner provisioning.
4. Enforce server-derived tenant context and role/store authorization in the API.
5. Add negative integration tests proving cross-business reads and writes are rejected.
6. Implement product catalogue CRUD using the tenant-scoped data-access layer.
7. Implement a sale command that atomically records sale lines, payment state and stock movements, with idempotency.
8. Add unit, integration and browser tests before adding more modules.

## Safety note

Do not use this scaffold for live retail transactions. It has no persistence, authentication, authorisation, backups, accounting controls or production deployment configuration.
