# Reliability, Security & Operations Runbook

This runbook defines operational controls for the AI-BOS modular monolith. It is a deployment checklist, not evidence that production infrastructure has already been provisioned.

## Runtime and deployment
- Run on a supported Node.js LTS release and deploy reviewed immutable commits. Keep dependency lockfiles authoritative.
- Configure `NODE_ENV=production`, exact HTTPS `WEB_ORIGINS`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `TURSO_DATABASE_URL` and remote `TURSO_AUTH_TOKEN`.
- Store credentials only in the hosting provider secret store. Never put Supabase service-role keys, Turso tokens, device pairing tokens or provider credentials in browser variables, source control or logs.
- Terminate TLS at a trusted ingress. Restrict direct API access where possible. Do not enable proxy trust globally unless trusted proxy ranges are precisely configured; spoofed forwarding headers must not bypass IP controls.
- Apply migrations as a controlled release step, once per environment and before dependent application code. Use expand/deploy/backfill/contract sequencing for schema changes.

## Health and graceful shutdown
- `GET /health` is process liveness only; it does not prove database health.
- `GET /ready` executes a database query and returns 503 when the operational database is unavailable. Use it for readiness probes and `/health` for liveness.
- SIGINT/SIGTERM handlers close Fastify and the database client. Configure the platform termination grace period to allow in-flight requests to finish.
- Alert on sustained readiness failures, 5xx/429 increases, latency regressions, process restarts, memory pressure and database connectivity failures. Correlate alerts with deployment commit and request ID.

## Security controls
- Supabase Auth remains the identity authority. Access tokens are verified server-side and verified email is required for business operations.
- Business, store and permission are resolved from authenticated membership. Client-supplied IDs are selectors, never authorization proof.
- Keep least-privilege roles, store grants and audit events. Suspend compromised staff and revoke device pairings promptly.
- Request bodies/timeouts are bounded, CORS is exact-origin allowlisted, unexpected errors are generic and security headers are applied. Production responses add HSTS; enforce HTTPS at ingress.
- API logs redact Authorization, Cookie, device-token and Set-Cookie headers. Do not log request bodies, payment data, credentials or customer PII. Use request IDs for correlation.
- Current rate limiting is in-memory per process, not a distributed quota. Configure ingress/WAF limits and add a shared limiter before horizontal scaling or high-volume public exposure.
- Rotate credentials after suspected exposure. Keep provider credentials in a secret manager when provider adapters are introduced. Review dependency updates and run CI/security scanning before release.

## Database and migrations
- Turso/libSQL is the operational source of truth. Do not add dual writes. Preserve integer paise, fixed-precision quantities, immutable stock movements/journals, transactions and idempotency.
- The migration runner records filenames in `__app_migrations`; CI executes the actual compiled runner against a fresh temporary database, checks all files and final tables, then reruns it for replay safety.
- Back up before production migrations. Rehearse risky changes against a recent restored copy. Verify migration history, foreign keys, indexes, row counts and smoke tests before promotion.
- Never edit migration history to bypass a failure. Stop rollout and use a reviewed forward fix or verified restore procedure.

## Backup, restore and disaster recovery
- Automated backups/PITR are not provisioned by this repository. Enable the database provider's supported backup policy for the selected plan and document retention, restore granularity and region.
- Approve RPO and RTO with the business before live onboarding. Verify actual provider guarantees; do not assume a free-tier retention guarantee.
- Before a release/migration, confirm a recoverable backup and record timestamp, database identity, migration head and release commit. Encrypt exports and restrict access.
- Restore into an isolated database first. Run integrity checks, verify `__app_migrations`, compare business/store/product/sale/stock/journal counts and totals, then run authenticated read and controlled write smoke tests.
- Never test restore by overwriting the only production database. Keep the original read-only until reconciliation and business sign-off. Perform recurring restore drills; an untested backup is not a verified recovery control.

## Monitoring and incident response
- Collect request volume, latency percentiles, status codes, process health, CPU/memory, restarts and database errors. Restrict log access and set retention policy.
- Alert on readiness failures, 5xx/429 spikes, migration failures, abnormal auth failures, unusual role changes, repeated pairing failures and stock/finance reconciliation discrepancies.
- Incident sequence: acknowledge and assign lead; identify affected tenant/store/time; preserve request IDs/audit/provider logs; contain by disabling accounts/devices/credentials or restricting ingress; assess transaction integrity; recover with reviewed forward fix or verified restore; reconcile stock/cash/sales/journals; communicate impact and document root cause/actions.
- Never delete or rewrite immutable sales, stock movements or journals during cleanup. Use supported reversals/adjustments with approval and audit trails.
- Treat credential exposure as a security incident: rotate secret, revoke sessions/tokens where supported, inspect audit events and verify the new secret is absent from logs/browser bundles.

## Release checklist
- [ ] CI green on exact release commit: typecheck, frontend/backend build, API/database tests and migrations.
- [ ] Production secrets are in secret store and absent from web build.
- [ ] Supabase redirects, email delivery, password policy and recovery flows verified in production project.
- [ ] CORS contains approved HTTPS origins; TLS and ingress limits enabled.
- [ ] Recent backup exists; restore owner/procedure known and restore drill current.
- [ ] Migrations reviewed, rehearsed and applied once before dependent app rollout.
- [ ] Liveness/readiness, logs, request IDs, alerts and on-call ownership configured.
- [ ] Smoke tests cover login, tenant/store isolation, checkout, stock movement, return/refund, cash close and accounting balance checks in non-production.
- [ ] Payment/tax/accounting/provider/hardware adapters have required vendor/accountant validation.
- [ ] Offline POS and multi-counter conflict resolution tested before claiming offline capability.

## Known operational boundaries
- No production hosting, WAF, shared limiter, secret manager, automated backup schedule, restore drill, SIEM, pager/on-call integration or approved uptime SLO is provisioned here.
- Readiness proves a simple database query only; it does not verify Supabase, migration compatibility, write capacity or provider health.
- Rate limits are per process. POS remains online-only; offline checkout and multi-counter sync are not implemented.
- Provider registry entries are not live integrations. Payment settlement/webhook verification and hardware adapter validation remain separate work.
- Finance, GST and inventory-valuation limitations remain in the implementation status. Do not use for statutory filing or live retail transactions until operational and domain validation gates are satisfied.
