# Implementation Status

**Branch:** `feat/turso-supabase-foundation`  
**Status:** Turso/Supabase architecture migration in progress; not production-ready.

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
- Analytics: generate initial reports from Turso. TiDB is deferred until a separate analytical read model is justified.
- AI: later, with deterministic business records remaining the source of truth.

## Implemented foundation before this migration

- pnpm workspace, Next.js shell and Fastify API shell.
- Business, store, membership, role/permission and audit-event domain design.
- Business provisioning and server-side membership/store permission resolution logic.
- A no-API fictional supermarket demo in `demo/`, which must remain intact.

## Migration work in progress

- Replace PostgreSQL-specific Drizzle schema/driver/migrations with Turso/libSQL.
- Replace PostgreSQL local development and CI assumptions.
- Introduce server-side Supabase token verification.
- Update business provisioning to link verified Supabase identities to Turso profile rows.
- Keep the existing tenant and permission model, adapted to SQLite/libSQL constraints.

## Product rules

- The business is the tenant; stores/branches belong to a business.
- Supabase verifies identity. Turso owns application profile, business and operational data.
- Never trust client-supplied user_id, business_id or store_id as authorization. Resolve membership and permissions on the server.
- Record every stock movement; opening/closing is a daily operations event, not a substitute for per-sale inventory writes.
- TiDB is not part of the first-customer deployment. Do not add a dual-write path.
- Scheduled reminders and actual user-confirmed opening/closing events are distinct records.

## Not production-ready

- Authentication routes and full Supabase identity-to-profile provisioning.
- Business provisioning HTTP route and complete authorization middleware.
- POS, stock ledger, purchases, daily opening/closing and report modules.
- Offline synchronization and multi-counter conflict/reconciliation policy.
- Production secrets, backups, restore drills, monitoring and deployment validation.

## Next vertical slices

1. Finish Turso schema, migration, client and CI conversion; run SQLite/libSQL integration tests.
2. Add Supabase token verification and an authenticated identity/profile upsert.
3. Expose business workspace provisioning using only the verified server-side user identity.
4. Add products and a stock movement ledger.
5. Add atomic, idempotent sale commands and concurrency tests.
6. Add daily opening/closing events and configurable store schedules.
7. Generate reports from operational records; revisit TiDB only after measuring query/data needs.

Do not use this scaffold for live retail transactions until the security, concurrency, backup/restore and operational validation above is complete.
