# Store-Day Operational Reporting — Initial Contract

**Status:** Daily summary endpoint and dashboard view implemented.

## Reporting window
- Reports are scoped to a single business and store.
- The business date is the store-local calendar date.
- The report uses the corresponding store-day session's opening and closing timestamps.
- For an open session, the window ends at the current time.
- If no store-day session exists for the requested date, the API returns an empty summary.

## Current metrics
- Sale count, subtotal, discounts, tax and total sales.
- Return count and recorded refund total.
- Net sales after recorded refunds.
- Expense count and total by category.
- Payment collection by tender method.
- Cash sales and cash refunds.
- Expected drawer cash, counted closing cash and recorded variance.
- Top products by sold quantity, with returned quantities and amounts shown separately.

## Data authority
- Sales and payments are sourced from immutable POS records.
- Returns and refund allocations are sourced from immutable return records.
- Expenses are sourced from immutable expense records.
- Expected cash is reconciled from the append-only cash drawer event ledger.
- The dashboard is a read model; it does not write or adjust operational records.

## Explicit exclusions
- No COGS, gross margin, net profit or inventory valuation.
- No GST/tax return or statutory accounting reports.
- No multi-day/monthly/annual reporting or CSV/PDF export.
- No budget, target, forecast or anomaly detection.
- No TiDB analytical replica yet.

Do not present net sales minus expenses as profit. COGS, payroll accruals, tax treatment and other accounting inputs are not yet modeled.
