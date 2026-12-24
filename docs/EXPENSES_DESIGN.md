# Store Expense Ledger — Initial Domain Contract

**Status:** Immutable expense recording implemented; not a complete accounting module.

## Expense record
- Each expense belongs to one business and store.
- Required fields: category, description, positive amount in integer paise and payment method.
- Optional reference can store a bill/reference number.
- Methods: cash, UPI, card, bank transfer and other.
- Expense number is allocated per store.
- Each create request requires a business-scoped idempotency key and request fingerprint.

## Cash handling
- Cash expenses require an open store-day session.
- The expense record and negative `cash_payout` drawer event are written in one transaction.
- Cash expenses are rejected if the recorded drawer balance is insufficient.
- Non-cash expenses do not affect the cash drawer.
- Replays return the original expense; reuse of a key with a different payload is rejected.

## Immutability and audit
- Expense records cannot be updated or deleted.
- Each expense creation writes an audit event.
- Corrections must be represented by a separate reversal/adjustment workflow when implemented.

## Explicit exclusions
- No double-entry accounting or general ledger.
- No tax treatment, GST input credit, depreciation or deductible/non-deductible classification.
- No supplier invoice matching, accounts payable or supplier payment ledger.
- No bank statement import or bank reconciliation.
- No expense approval workflow, receipt/document attachment or reimbursement process.
- No cash expense policy by role or amount threshold.

Do not treat the expense list as a statutory accounting ledger or profit-and-loss statement.
