# ADR-0004: Safe Offline POS and Multi-Counter Inventory

**Status:** Accepted design constraint; implementation deferred.

## Context

Retail stores may lose internet connectivity while multiple billing counters continue operating. A browser-local queue by itself is not sufficient: two disconnected counters can both sell the same last unit, and neither device can observe the other's transactions. Accepting offline sales against a cached global stock number would silently weaken the inventory non-negative invariant.

## Decision

Do not enable offline checkout until the application has a server-authorized, terminal-scoped stock allocation protocol.

The intended protocol must include:

1. **Terminal identity:** each POS device is registered to one business/store and has a revocable terminal identity.
2. **Stock quota reservation:** while online, the server allocates a bounded quantity per product to a specific terminal. Allocated quantities are excluded from stock available to other terminals and online checkouts.
3. **Price/tax snapshot:** the allocation or signed offline session carries the catalogue price, tax and product identity snapshot that the terminal is permitted to use while disconnected.
4. **Durable local outbox:** offline receipts and payment declarations are persisted locally with unique event IDs and monotonic device sequence numbers.
5. **Authenticated sync:** reconnect sync is idempotent, verifies terminal ownership, allocation scope, remaining quota, event order and payload integrity, and writes the accepted sale, payment declarations, audit event and stock movement atomically.
6. **Quota release:** unused allocations can be returned only through an authenticated online release/expiry workflow; an expired or revoked allocation cannot authorize new offline sales.
7. **Conflict policy:** sales beyond the allocated quota are rejected for manager review. The server never silently drives stock negative to make sync succeed.
8. **Payment semantics:** offline cash is a locally declared tender, not provider-verified settlement. UPI/card payments require an explicit offline/provider policy and must not be represented as verified when no provider confirmation exists.

## Consequences

- Offline availability is bounded by stock reserved to each terminal; this may temporarily reduce stock available to other counters.
- Device registration, secure key storage, quota lifecycle, sync retries, duplicate replay, terminal revocation and audit trails become part of the POS domain.
- A plain optimistic IndexedDB queue is not an acceptable substitute for stock allocation.
- Until this protocol is implemented and tested, POS checkout remains online-only. The current API remains authoritative for prices, tax, stock and payment allocations.

## Validation required before enabling

- Two or more terminal simulation with the same scarce SKU.
- Terminal lost/revoked while offline and attempted late sync.
- Duplicate, reordered and partially retried sync batches.
- Price/tax change after terminal allocation.
- Allocation expiry and unused stock release.
- Cash drawer reconciliation across offline sessions.
- Device storage loss, browser refresh and application upgrade recovery.
- Multi-instance API and Turso contention tests.
