# Local development — Turso/libSQL and Supabase Auth

The API uses Drizzle ORM with Turso/libSQL as its operational database. Supabase Auth is responsible for credentials, email verification and authentication sessions.

## Local database

For local development, use a libSQL file database. Copy `apps/api/.env.example` to `apps/api/.env` and keep:

```text
TURSO_DATABASE_URL=file:./local.db
TURSO_AUTH_TOKEN=
```

For a hosted Turso database, set its libSQL URL and auth token in the deployment's secret manager. Never commit real tokens.

## Supabase Auth configuration

Create/configure a Supabase project and set:

```text
SUPABASE_URL=
SUPABASE_ANON_KEY=
```

Supabase stores passwords and authentication sessions. The application database stores the verified Supabase user ID, profile fields, businesses, stores, memberships and operational records. Do not store passwords or raw Supabase access tokens in Turso.

## Install and migrate

From the repository root:

```bash
pnpm install
pnpm --filter @ai-bos/api db:migrate
pnpm typecheck
pnpm build
pnpm test
```

The API and migration runner load `apps/api/.env` automatically. API startup validates the required Turso and Supabase settings; a remote Turso URL also requires `TURSO_AUTH_TOKEN`. The API exposes `/health` for liveness and `/ready` for database readiness.\n\nEvery runtime database connection explicitly enables SQLite foreign-key enforcement. Migration files are applied in filename order by the libSQL migration runner. Each file runs in its own SQLite write transaction and is recorded in `__app_migrations`, so a failed migration is not marked as applied. The initial migration creates the identity profile, business, store, membership, role/permission and audit foundations, and seeds system roles and permissions.

## Important limitations

- A local file database is for development and tests, not a substitute for a production Turso deployment.
- The current foundation is not the complete retail data model.
- Supabase token verification is only one part of authentication; business provisioning and full tenant-aware route authorization still need to be completed.
- Offline billing, multi-counter conflict handling, backups, restore drills and production monitoring are not yet validated.
- Do not use this scaffold for live retail transactions.
