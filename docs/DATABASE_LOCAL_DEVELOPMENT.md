# Local PostgreSQL development

The API uses PostgreSQL with Drizzle ORM. The local database is for development and automated tests only.

## Start the database

From the repository root:

```bash
docker compose up -d postgres
```

Wait until the container health check reports healthy.

## Configure the API

Copy `apps/api/.env.example` to `apps/api/.env`. The example URL points to the local Docker database:

```text
DATABASE_URL=postgres://aibos:aibos_local_dev_only@localhost:5432/aibos
```

Do not use this local password or commit real credentials in a production environment.

## Install dependencies and apply migrations

From the repository root:

```bash
pnpm install
pnpm --filter @ai-bos/api db:migrate
```

The migration creates users, businesses, stores, memberships, role/permission catalogs, store access mappings and audit events. It seeds the initial system roles and permissions.

## Run checks

```bash
pnpm typecheck
pnpm build
pnpm test
```

The database integration test checks the seed data, case-insensitive email uniqueness and a composite foreign-key rule that prevents a membership in one business from being assigned to another business's store.

## Important limitations

- The migration has not been applied to a production database.
- The current schema is an initial identity/tenant foundation, not the complete retail data model.
- Authentication, password hashing, email verification, sessions, tenant-aware API authorization and PostgreSQL row-level security are not implemented yet.
- The test only proves selected database constraints. It does not prove complete application-level tenant isolation.
- Never use the local development database for live retail transactions.
