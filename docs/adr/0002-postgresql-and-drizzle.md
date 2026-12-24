# ADR 0002: Turso/libSQL and Drizzle as the initial operational database

- **Status:** Accepted for the initial customer phase; validate concurrency, sync and recovery before live retail use.
- **Date:** 2026-12-22

## Decision

Use a shared Turso/libSQL database as the authoritative operational database for the first customer cohort, with Drizzle ORM and versioned SQL migrations. Supabase Auth is the identity provider. The business is the logical tenant boundary; stores are branches within a business.

Turso stores application profile records, businesses, stores, memberships, roles, permissions, operational records and audit events. Supabase Auth stores and verifies credentials, email confirmation and authentication sessions. Do not duplicate passwords or Supabase session tokens in Turso.

TiDB is deferred. It may be introduced later as an analytical read model after a reliable, replayable change/data-export pipeline exists and reporting workloads justify the additional system.

## Why this is appropriate for the initial phase

- A shared database is operationally simpler for a small first cohort than one database per shop.
- Drizzle keeps database access typed and supports libSQL.
- Supabase Auth avoids building password storage, email verification and session lifecycle ourselves.
- Deferring TiDB avoids operating a second database and a cross-database consistency pipeline before there is a demonstrated need.

## Required safeguards

- Every business-owned row must carry a business_id or be reachable only through a parent whose business_id is validated.
- Composite foreign keys must prevent cross-business store and membership references.
- The API must verify Supabase access tokens server-side and derive user identity from the verified token. Never accept a user ID as proof of identity from request JSON.
- Every business query and mutation must be scoped through a server-resolved active membership and permission context.
- Use database transactions for each sale command, including sale header, lines, payment state and stock ledger movements.
- Use idempotency keys for retryable commands.
- Do not treat scheduled opening/closing reminders as proof that a store actually opened or closed. Record user-confirmed operational events separately.
- Keep money in integer paise and define quantity precision and tax rounding explicitly.

## Validation required before live retail use

- Concurrent writes from multiple counters and stock contention behavior.
- Atomic sale + payment-state + stock-ledger writes and rollback.
- Idempotent retries after timeout or network interruption.
- Tenant isolation and cross-business constraint tests.
- Migration, backup/restore and recovery drills.
- Offline behavior and reconciliation, if offline billing is enabled.

## Consequences

The first implementation has one shared Turso database with business-scoped rows. Do not introduce TiDB until measured reporting scale requires it. Turso is the operational source of truth; any future analytical store is a derived read model, never a second writer for inventory or money.
