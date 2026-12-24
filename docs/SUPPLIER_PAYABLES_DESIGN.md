# Supplier Invoices and Payables — Initial Contract

**Status:** Supplier invoice headers and payment allocations implemented; not a full accounts-payable system.

## Invoice records
- An invoice belongs to one business, store and active supplier.
- Required values: supplier invoice reference/number and positive total in integer paise.
- Optional due date and link to a goods receipt.
- If linked, the goods receipt must belong to the same supplier, business and store.
- The same goods receipt cannot be linked to multiple supplier invoices.
- Invoice creation is idempotent and audited.
- Invoice headers are immutable.

## Payments
- Payments are allocated to one supplier invoice.
- Partial payments are supported; overpayment is rejected.
- Methods: cash, UPI, card, bank transfer and other.
- Cash payments require an open store day and sufficient cash in the drawer; payment and cash-payout event are atomic.
- Non-cash payments do not alter the cash drawer.
- Payment records are immutable and idempotent.
- Outstanding balance is calculated as invoice total less recorded payment allocations.

## Inventory boundary
- Goods receiving increases stock.
- Recording a supplier invoice does not increase stock again.
- A linked invoice is a financial reference to an existing goods receipt, not another inventory movement.

## Explicit exclusions
- No purchase orders or approval workflow.
- No invoice line-level matching, GST split, TDS or input tax credit.
- No debit notes, credit notes, supplier returns or invoice void workflow.
- No payment allocation across multiple invoices.
- No supplier statement reconciliation or AP aging reports.
- No bank/UPI provider verification or bank statement import.

This is an initial operational payable ledger, not a statutory accounts-payable or general-ledger module.
