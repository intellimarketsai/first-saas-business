# POS Checkout — Initial Domain Contract

**Status:** Implemented foundation; not yet production-certified.

## Authoritative inputs
- The server resolves the authenticated Supabase identity, business membership, role permissions and store access.
- The client submits product IDs, quantities, optional line discounts, payment allocations and an idempotency key.
- Product name, SKU, selling price, tax rate and cost snapshot are read from the operational catalogue. The API does not trust client-submitted prices or tax rates.

## Quantity and money precision
- Product quantities are signed integer millionths of the product's base unit (`quantity_micros`; scale 1,000,000).
- Money is integer paise (`*_minor`).
- Tax rates are integer basis points (`tax_rate_bps`; 500 = 5%).
- Gross line amount is rounded half-up from `unit_price_paise × quantity_micros ÷ 1,000,000`.
- Line discount is subtracted from gross before tax.
- Line tax is rounded half-up from `taxable_paise × tax_rate_bps ÷ 10,000`.
- Invoice total is the sum of rounded line totals. Tax is currently represented as a single rate/amount, not a CGST/SGST/IGST breakdown. GST invoice compliance and tax treatment require separate domain validation before live use.

## Payment allocation
- Supported recorded tender types: cash, UPI, card, bank transfer and other.
- Split tender is supported.
- Payment allocations must be positive integer paise and sum exactly to the sale total.
- This records a payment allocation only. It does not verify a UPI/card/bank payment with a provider. Do not treat a client-supplied reference as proof of settlement.

## Atomic checkout
One Turso transaction:
1. Checks the business-scoped idempotency key and request fingerprint.
2. Loads active catalogue products and computes prices/tax on the server.
3. Allocates the next receipt number for the store.
4. Inserts immutable sale header, item snapshots and payment allocations.
5. Atomically decrements each store/product stock balance, requiring sufficient stock.
6. Appends one immutable stock movement per sale line.
7. Writes an audit event.

If any item is out of stock or any insert/constraint fails, the transaction rolls back all sale, payment, counter and stock changes.

## Idempotency and tenant isolation
- Sale idempotency is unique per business and the request fingerprint includes business and store scope.
- Replaying the same key and request returns the existing receipt. The POS client retains the same idempotency key across retries while the checkout remains pending.
- Reusing a key for a different request or another store is rejected.
- Sale, line, payment, product, store and inventory relationships use business/store-scoped constraints where applicable.
- Read APIs require the `sales.read` permission and a server-validated store context.

## Immutability and corrections
Completed sales, sale lines, payment allocations and stock movements cannot be updated or deleted at the database level. Partial returns and full-sale voids are represented by separate immutable return/reversal records, refund allocations and compensating stock movements. Exchanges are not yet implemented.

## Corrections and full voids\n- Partial returns are recorded against original sale-item IDs, with cumulative quantity caps and prorated original line value.\n- A full void is allowed only before any prior return, requires the complete original item set to be restocked, the full original sale total to be refunded, and refund methods/amounts to match the original tender allocations.\n- Full void requires the `pos.void` permission (owner/admin/manager by default), creates a separate `V-` record and audit event, and never edits/deletes the original sale.\n- Refund allocations are records only; external payment providers are not called.\n\n## Explicit exclusions
- No provider-side payment verification or settlement reconciliation.
- No cash tender/change-due accounting.
- No sale-level discount allocation; only line discounts.
- No exchanges or return-policy/approval workflow.
- No GST component split or statutory invoice certification.
- No offline checkout or multi-counter conflict resolution.
- Concurrency tests cover simultaneous stock deductions, checkout and cash payouts, but no production load, multi-instance, backup/restore or disaster-recovery certification.

Do not use the current checkout implementation for live transactions until the excluded workflows and operational controls are validated.
