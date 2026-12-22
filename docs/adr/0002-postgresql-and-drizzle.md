# ADR 0002: Initial relational database direction

- **Status:** Accepted for the first production implementation; subject to a focused workload proof of concept before live retail use.
- **Date:** 2026-12-22

## Decision

Use managed PostgreSQL as the authoritative transactional database for the initial cloud SaaS backend, with Drizzle ORM and versioned SQL migrations.

The initial deployment uses a shared PostgreSQL cluster/database with business-scoped rows. The business is the logical tenant boundary; a store is a branch inside that tenant. The application must derive tenant context from authenticated membership and scope every query and mutation accordingly.

## Why PostgreSQL first

- Retail operations need relational constraints and multi-row transactions across sales, sale lines, payments and stock movements.
- PostgreSQL provides mature transaction semantics, foreign keys, unique constraints and row-level security policies.
- Conventional PostgreSQL operations make backups, restores, migration workflows and local development well understood.
- Drizzle supports PostgreSQL and SQL migrations while keeping schema and queries in TypeScript.

## Why not Turso as the primary transactional store yet

Turso/libSQL remains a valid candidate for a future local/offline or distributed edge data layer. However, its newer Turso Sync product and the older libSQL Embedded Replicas are distinct approaches. We should not select a sync topology before we have measured offline POS requirements, conflict semantics, concurrent-counter behavior and reconciliation.

We will run a focused proof of concept before live transactions to validate:
- concurrent sale writes from multiple counters;
- atomic sale + payment-state + stock-ledger writes;
- idempotent retries;
- tenant-aware unique and foreign-key constraints;
- backup/restore and migration behavior;
- connection pooling and expected deployment-region latency.

## Tenant isolation requirements

- Every business-owned table includes a business_id or is reachable only through a parent whose business_id is validated.
- Composite foreign keys must prevent a row in one business from referencing a store or membership in another business.
- All data-access methods require a server-resolved tenant context.
- PostgreSQL row-level security should be added as defense in depth once the connection/transaction layer reliably sets transaction-local user and business context. It does not replace application authorization.
- The runtime database role must not own protected tables or have BYPASSRLS privileges when RLS is enabled.

## Consequences

We can implement identity, businesses, memberships, stores and future POS modules against a mature relational baseline. The initial topology is not database-per-store or database-per-branch. Revisit per-tenant databases only if measured isolation, regulatory, backup/restore or scaling requirements justify the operational overhead.
