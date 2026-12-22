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
- Fastify TypeScript API service
- API health endpoint at `GET /health`
- Environment template with no secrets
- Basic TypeScript build/typecheck scripts

## Deliberately not implemented yet

- Authentication and session management
- Business/tenant/store provisioning
- Database schema, migrations and persistence
- Product catalogue and stock ledger
- POS sales, payments, invoices and returns
- Offline-first storage and synchronisation
- Hardware integrations
- Financial/accounting workflows
- AI and automation

These are not omitted accidentally. Database and tenant decisions require a recorded architecture decision and a working proof of concept before business data is written.

## Next vertical slice

1. Decide and record tenant boundary (business vs physical store).
2. Test Turso/libSQL for transactional POS writes and concurrent counters; compare a conventional relational option if the proof of concept fails.
3. Define the initial identity, business, store, product, sale and stock-movement schema.
4. Implement migrations and repository/data-access layer.
5. Implement authentication and server-side tenant/role enforcement.
6. Implement product catalogue CRUD.
7. Implement a sale command that atomically records sale lines, payment state and stock movements, with idempotency.
8. Add unit, integration and browser tests before adding more modules.

## Safety note

Do not use this scaffold for live retail transactions. It has no persistence, authentication, authorisation, backups, accounting controls or production deployment configuration.
