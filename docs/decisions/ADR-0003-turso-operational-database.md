# ADR-0003: Turso/libSQL as the initial operational database

- **Status:** Accepted for the initial customer cohort; subject to workload and reliability validation.
- **Date:** 2026-12-23
- **Supersedes:** The PostgreSQL-first implementation direction in earlier planning text and ADRs where they conflict.

## Context
The first deployment is intended to serve a small cohort of approximately five to six small retail businesses. Cost and operational simplicity matter, while the application still requires transactional writes, relational constraints, migrations and tenant isolation.

## Decision
- Use Supabase Auth for identity, credentials, email verification and sessions.
- Use one shared Turso/libSQL database as the initial operational source of truth.
- Keep business as the logical tenant and scope operational rows to business and store.
- Use Drizzle ORM and Drizzle Kit for schema and migrations.
- Keep TiDB deferred. If adopted later, it will be a derived analytical read model populated from operational events/exports, not a second independently writable source of truth.
- Build as a TypeScript modular monolith initially.

## Consequences
- Validate libSQL transaction behaviour, concurrent POS writes, migration safety, backup/restore and operational limits before live use.
- Tenant authorization must be derived server-side from verified Supabase identity and active membership.
- Multi-counter offline writes are not assumed safe. Define and test explicit idempotency, conflict and reconciliation policies before offline billing is enabled.
- Integer paise are used for money. Product quantities use integer millionths of a base unit.
- Reconsider database topology only when measured workload, isolation, compliance, backup/restore or scaling requirements justify the operational cost.

## Revisit triggers
- Sustained write contention or latency outside the product's agreed service objectives.
- Backup/restore or regional availability requirements not adequately met.
- Analytics workload materially affects operational transactions.
- Customer isolation or compliance requirements justify dedicated databases.
