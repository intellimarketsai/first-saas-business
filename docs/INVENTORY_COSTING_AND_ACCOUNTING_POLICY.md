# Inventory Costing and Accounting Policy (Pilot)

**Status:** pilot policy for the initial single-store supermarket rollout. This is an operational accounting baseline, not a substitute for the retailer's CA-approved chart of accounts or GST treatment.

## Costing decision

Use the product's current `costPriceMinor` as the sale-time cost snapshot for the pilot. The value is an integer number of paise and is copied into each sale item at checkout; later catalogue edits do not rewrite historical sale COGS. Receipt and manual inventory movements retain their own integer-paise `unitCostMinor` snapshots.

Do not enable per-store weighted-average cost (WAC) in this pilot phase. WAC per store-product is technically practical, but it requires a durable valuation layer that is reconciled on every receipt, sale, return/restock, supplier return, transfer, count variance and opening-balance import. Introducing only part of that layer would create a second inventory source of truth. The pilot has one store and can operate with a controlled cost-price update workflow and explicit movement cost overrides. Revisit WAC before multi-store rollout or where purchase-cost volatility makes the snapshot policy materially misleading.

### Operating controls

- Maintain `costPriceMinor` in integer paise; never enter rupees as floating-point values.
- Update cost price before the next sale when a supplier cost change is approved.
- Use explicit `unitCostMinor` on opening, damage and manual adjustment movements when the product master cost is not the appropriate valuation.
- Sale COGS is the product cost snapshot at checkout; returns reverse only the original sale COGS for quantities actually restocked.
- Reconcile opening quantities and their cost basis before enabling live financial reporting.
- Historical sales created before COGS journals require a separately approved backfill/reconciliation; this change does not rewrite historical data.

## Double-entry rules

| Event | Debit | Credit |
|---|---|---|
| Opening stock | 1200 Inventory Asset | 3005 Opening Balance Equity |
| Damage / shrinkage / write-off | 6100 Inventory Shrinkage & Write-off | 1200 Inventory Asset |
| Positive stock-count variance | 1200 Inventory Asset | 5050 Inventory Count Variance |
| Negative stock-count variance | 5050 Inventory Count Variance | 1200 Inventory Asset |
| Goods receipt | 1200 Inventory Asset | 2010 GRNI |
| Matched supplier invoice | 2010 GRNI | 2000 Accounts Payable |
| Invoice above receipt value | 2010 GRNI + 5100 Purchase Price Variance | 2000 Accounts Payable |
| Invoice below receipt value | 2010 GRNI | 2000 Accounts Payable + 5100 Purchase Price Variance (credit) |

A goods receipt recognizes inventory once and parks the liability in GRNI. A linked supplier invoice clears the receipt's GRNI amount and records any difference in Purchase Price Variance; it must not debit Inventory Asset a second time. Supplier invoices without a linked goods receipt retain the legacy direct Inventory Asset / Accounts Payable posting and must only be used when no receipt was previously posted for those goods.

## Precision and reconciliation

- Quantities are integer millionths of the product base unit.
- Money and journal lines are integer paise.
- Line extensions use integer BigInt arithmetic with half-up rounding at the paise boundary.
- Journal debits must equal credits; a journal failure rolls back the enclosing inventory or purchasing transaction.
- Report aggregations accumulate in BigInt and reject totals outside JavaScript's safe integer range before returning JSON numbers.

## Pilot sign-off required

Before production financial sign-off, the retailer's accountant should approve opening-balance equity mapping, the expense/variance account mapping, tax-inclusive versus tax-exclusive invoice treatment, supplier invoice matching policy, and whether purchase price variance should be expensed or allocated to remaining inventory. The current mismatch rule expenses the difference and does not prorate it across stock already sold and stock remaining.
