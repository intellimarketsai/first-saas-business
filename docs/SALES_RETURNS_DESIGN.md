# Sale Returns and Refunds — Initial Domain Contract

**Status:** Partial returns and full-sale voids implemented; not production-certified.

## Return request
- A return is scoped to the original sale, business and store.
- Each line references an original sale-item ID; the client cannot submit a new product price or refund amount.
- The server verifies that the sale item belongs to the original sale.
- The client must state whether each returned unit is eligible to be restocked.
- Return quantity is cumulative across all returns and cannot exceed the quantity originally sold.

## Refund calculation
- Refund value is derived from the original sale line total, including its recorded discount and tax.
- Partial return value is prorated using integer arithmetic and half-up rounding.
- When the remaining quantity is returned in full, the remaining unrefunded line value is used. This prevents rounding drift across multiple partial returns.
- Refund allocations must sum exactly to the calculated return value.
- Money remains integer paise; quantity remains integer millionths of the product's base unit.

## Atomic return transaction
One Turso transaction:
1. Checks the business/store-scoped idempotency key and request fingerprint.
2. Verifies the original sale and each referenced sale line.
3. Computes the remaining returnable quantity and refundable value.
4. Allocates a store-specific return number.
5. Inserts immutable return header, item and refund-allocation records.
6. For restockable items only, increases the store/product balance and appends a positive `customer_return` inventory movement.
7. Writes an audit event.

Any validation or write failure rolls back the return, refund allocations, counter and stock changes.

## Full-sale void\n- Only owner/admin/manager roles receive `pos.void` by default.\n- A void is rejected if any prior return/void exists for the sale.\n- The void must include every original sale line at its full sold quantity and restock every line.\n- Refund allocations must equal the full original sale total.\n- A void is stored as a separate immutable return record with `return_type = void`, a `V-` number, `sale.voided` audit event and compensating stock movements. The original sale and payment rows remain unchanged.\n- Idempotency replay is supported; a second void with a different key is rejected.\n\n## Refund allocation limitations
- Recorded methods: cash, UPI, card, bank transfer and other.
- The system records refund allocations; it does not initiate or verify provider-side refunds.
- Full-sale voids must reverse the original tender methods and amounts exactly. Partial returns currently allow a selected refund method and do not yet enforce original-tender matching.
- No approval threshold, manager override or refund fraud policy is implemented.

## Immutability
Sales, sale items, payments, returns, return items, refund allocations and inventory movements cannot be updated or deleted. Corrections must be represented by additional reversal/adjustment records.

## Explicit exclusions
- No exchanges.
- No provider API integration or settlement reconciliation.
- No original-tender refund enforcement for partial returns.
- No return reason code catalogue, inspection/quality-control workflow or restock approval.
- No return window or per-product return policy.
- No offline returns or multi-counter conflict handling.

Do not use this module for live refund processing until approval, provider settlement, tax/accounting and operational policies are validated.
