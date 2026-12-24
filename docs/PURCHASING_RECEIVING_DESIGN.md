# Supplier and Goods Receiving — Initial Domain Contract

**Status:** Implemented foundation; not yet production-certified.

## Supplier records
- Supplier records are scoped to a business and shared across its stores.
- Supplier name is unique case-insensitively within a business.
- Initial fields: name, phone, email and optional GSTIN.
- Bank details, supplier invoices, payable balances and supplier payment workflows are deliberately excluded.

## Goods receipt
A receipt records stock physically received from an active supplier at one store. It is not yet a purchase order or supplier invoice.

The request includes:
- Supplier ID
- Business/store context resolved from the authenticated membership
- Idempotency key
- Product IDs, received quantity and unit cost per base unit

The server loads product names/SKUs from the catalogue. It does not accept client-supplied product names or SKU snapshots.

## Precision
- Quantity is integer millionths of the product's base unit.
- Unit cost and receipt total are integer paise.
- Line cost is rounded half-up from `unit_cost_paise × quantity_micros ÷ 1,000,000`.
- No tax, freight, landed-cost allocation or GST invoice accounting is applied in this initial receipt workflow.

## Atomic receipt transaction
One Turso transaction:
1. Checks the business-scoped idempotency key and fingerprint, including store and supplier scope.
2. Verifies the supplier and every product are active in the business.
3. Allocates a store-specific goods-receipt number.
4. Inserts an immutable receipt header and immutable item snapshots.
5. Increases each store/product stock balance.
6. Appends a positive `purchase_receipt` stock movement for each line.
7. Writes an audit event.

Any failed validation, foreign-key check or write rolls back the receipt, counter, balance and movement changes.

## Explicit exclusions
- No purchase orders or approval flow.
- No supplier invoice capture or invoice matching.
- No supplier payable ledger or payment tracking.
- No returns to supplier or debit/credit notes.
- No landed cost, freight allocation, tax calculation or GST invoice certification.
- No automatic weighted-average/FIFO cost recalculation; received unit cost is retained as a movement/receipt snapshot.
- No offline receiving or multi-counter conflict handling.

Do not use this module as a complete purchasing/accounting workflow until the excluded records and reconciliation rules are implemented and validated.
