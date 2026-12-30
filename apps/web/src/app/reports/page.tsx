"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Report = {
  period: { from: string; to: string; days: number; scope: string; stores: Array<{ id: string; name: string; code: string }> };
  sales: { transactionCount: number; salesTotalMinor: number; refundsTotalMinor: number; netSalesMinor: number; subtotalMinor: number; discountMinor: number; taxCollectedMinor: number; refundedTaxMinor: number; netRevenueExTaxMinor: number; averageBasketMinor: number };
  profitability: { estimatedCogsMinor: number; estimatedGrossProfitMinor: number; grossMarginBps: number | null; expensesTotalMinor: number; estimatedOperatingContributionMinor: number; note: string };
  customers: { customersWithPurchases: number; repeatCustomers: number; anonymousTransactions: number; identifiedCustomerTransactions: number };
  inventory: { productStoreBalances: number; unitsOnHandMicros: number; lowStockCount: number; outOfStockCount: number; note: string };
  purchasing: { purchaseOrderCount: number; openPurchaseOrders: number; outstandingPurchaseOrderValueMinor: number; supplierOutstandingMinor: number };
  trend: Array<{ date: string; salesMinor: number; refundsMinor: number; netSalesMinor: number; transactions: number }>;
  paymentMix: Array<{ method: string; collectedMinor: number; refundedMinor: number }>;
  topProducts: Array<{ productId: string; name: string; quantitySoldMicros: number; quantityReturnedMicros: number; netSalesMinor: number; netRevenueExTaxMinor: number; estimatedGrossProfitMinor: number }>;
  stores: Array<{ storeId: string; storeName: string; storeCode: string; salesCount: number; salesMinor: number; refundsMinor: number; netSalesMinor: number; expensesMinor: number }>;
};

const money = (minor: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(minor / 100);
const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const csvCell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;
const inrCsv = (minor: number) => (minor / 100).toFixed(2);

export default function ReportsPage() {
  const { businessId, storeId, permissions } = useBusinessContext();
  const canRead = permissions.includes("reports.read");
  const [to, setTo] = useState(() => localDate(new Date()));
  const [from, setFrom] = useState(() => { const date = new Date(); date.setDate(date.getDate() - 29); return localDate(date); });
  const [scope, setScope] = useState<"accessible_stores" | "current_store">("accessible_stores");
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!businessId || !storeId || !canRead) { setReport(null); return; }
    setLoading(true); setError("");
    try {
      const query = new URLSearchParams({ from, to, scope });
      const result = await apiRequest<{ report: Report }>(`/reports/business-intelligence?${query.toString()}`, { businessId, storeId });
      setReport(result.report);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load business intelligence."); }
    finally { setLoading(false); }
  }, [businessId, storeId, canRead, from, to, scope]);

  useEffect(() => { load(); }, [load]);

  const maxTrend = useMemo(() => Math.max(1, ...(report?.trend.map((point) => point.salesMinor) ?? [])), [report]);
  const maxProduct = useMemo(() => Math.max(1, ...(report?.topProducts.map((product) => product.netSalesMinor) ?? [])), [report]);

  function exportCsv() {
    if (!report) return;
    const rows: Array<Array<string | number>> = [
      ["Report", "Business intelligence"], ["From", report.period.from], ["To", report.period.to],
      ["Scope", report.period.scope], ["Stores", report.period.stores.map((store) => store.name).join("; ")],
      [], ["Metric", "Value (INR)"],
      ["Sales total", inrCsv(report.sales.salesTotalMinor)], ["Refunds", inrCsv(report.sales.refundsTotalMinor)],
      ["Net sales", inrCsv(report.sales.netSalesMinor)], ["Net revenue excluding tax", inrCsv(report.sales.netRevenueExTaxMinor)],
      ["Estimated COGS", inrCsv(report.profitability.estimatedCogsMinor)], ["Estimated gross profit", inrCsv(report.profitability.estimatedGrossProfitMinor)],
      ["Operating expenses", inrCsv(report.profitability.expensesTotalMinor)], ["Estimated operating contribution", inrCsv(report.profitability.estimatedOperatingContributionMinor)],
      [], ["Daily trend"], ["Date", "Sales (INR)", "Refunds (INR)", "Net sales (INR)", "Transactions"],
      ...report.trend.map((point) => [point.date, inrCsv(point.salesMinor), inrCsv(point.refundsMinor), inrCsv(point.netSalesMinor), point.transactions]),
      [], ["Store performance"], ["Store", "Transactions", "Sales (INR)", "Refunds (INR)", "Net sales (INR)", "Expenses (INR)"],
      ...report.stores.map((store) => [store.storeName, store.salesCount, inrCsv(store.salesMinor), inrCsv(store.refundsMinor), inrCsv(store.netSalesMinor), inrCsv(store.expensesMinor)])
    ];
    const csv = rows.map((row) => row.map((value) => csvCell(value ?? "")).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = `business-intelligence-${from}-to-${to}.csv`;
    anchor.click(); URL.revokeObjectURL(url);
  }

  return <DashboardShell title="Reports & business intelligence" description="Understand sales trends, margin estimates, customers, stock health and branch performance.">
    {!canRead ? <div className="panel"><p className="helper-text">Your role does not have business reporting access.</p></div> : <>
      <section className="panel bi-toolbar">
        <label className="field"><span>From</span><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field"><span>To</span><input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="field"><span>Store scope</span><select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}><option value="accessible_stores">All stores I can access</option><option value="current_store">Selected store only</option></select></label>
        <div className="bi-toolbar-actions"><button className="secondary-button" onClick={load} disabled={loading}>{loading ? "Refreshing…" : "Refresh report"}</button><button className="primary-button" onClick={exportCsv} disabled={!report}>Export CSV</button></div>
      </section>
      {error && <div className="inline-error">{error}</div>}
      {report && <>
        <div className="bi-period-line"><span>{report.period.from} → {report.period.to}</span><span>{report.period.days} days · {report.period.stores.length} accessible stores in scope</span></div>
        <div className="metric-grid report-metrics bi-metrics">
          <div className="metric-card"><span>Net sales</span><strong>{money(report.sales.netSalesMinor)}</strong><small>{report.sales.transactionCount} transactions</small></div>
          <div className="metric-card"><span>Average basket</span><strong>{money(report.sales.averageBasketMinor)}</strong><small>Gross bill value per sale</small></div>
          <div className="metric-card"><span>Net revenue (ex tax)</span><strong>{money(report.sales.netRevenueExTaxMinor)}</strong><small>After recorded refunds</small></div>
          <div className="metric-card"><span>Estimated gross profit</span><strong>{money(report.profitability.estimatedGrossProfitMinor)}</strong><small>{report.profitability.grossMarginBps === null ? "Margin unavailable" : `${(report.profitability.grossMarginBps / 100).toFixed(1)}% estimated margin`}</small></div>
          <div className="metric-card"><span>Refunds</span><strong>{money(report.sales.refundsTotalMinor)}</strong><small>Recorded returns & voids</small></div>
          <div className="metric-card"><span>Discounts</span><strong>{money(report.sales.discountMinor)}</strong><small>POS line discounts</small></div>
          <div className="metric-card"><span>Operating expenses</span><strong>{money(report.profitability.expensesTotalMinor)}</strong><small>Recorded expense ledger</small></div>
          <div className="metric-card"><span>Estimated contribution</span><strong>{money(report.profitability.estimatedOperatingContributionMinor)}</strong><small>After estimated COGS & expenses</small></div>
        </div>
        <section className="panel bi-section">
          <div className="panel-heading"><div><div className="eyebrow">SALES TREND</div><h2>Daily sales performance</h2></div><span className="muted">Gross sales by local store date</span></div>
          <div className="bi-chart" role="img" aria-label="Daily sales bar chart">{report.trend.map((point) => <div className="bi-chart-column" key={point.date} title={`${point.date}: ${money(point.salesMinor)} sales`}><div className="bi-chart-bar" style={{ height: `${Math.max(point.salesMinor > 0 ? 3 : 0, point.salesMinor / maxTrend * 100)}%` }} /><span>{point.date.slice(5)}</span></div>)}</div>
          <div className="bi-chart-legend"><span><i /> Sales</span><span>Net sales for period: <strong>{money(report.sales.netSalesMinor)}</strong></span></div>
        </section>
        <div className="report-breakdowns bi-two-col">
          <section className="panel"><div className="eyebrow">PAYMENT MIX</div><h2>Collected vs refunded</h2>{report.paymentMix.length ? report.paymentMix.map((row) => <div className="breakdown-row" key={row.method}><span>{row.method.replaceAll("_", " ")}</span><strong>{money(row.collectedMinor - row.refundedMinor)}</strong></div>) : <p className="helper-text">No payment activity in this period.</p>}</section>
          <section className="panel"><div className="eyebrow">CUSTOMER ACTIVITY</div><h2>Customer insights</h2><div className="breakdown-row"><span>Customers with purchases</span><strong>{report.customers.customersWithPurchases}</strong></div><div className="breakdown-row"><span>Repeat customers</span><strong>{report.customers.repeatCustomers}</strong></div><div className="breakdown-row"><span>Identified customer transactions</span><strong>{report.customers.identifiedCustomerTransactions}</strong></div><div className="breakdown-row"><span>Anonymous transactions</span><strong>{report.customers.anonymousTransactions}</strong></div></section>
        </div>
        <section className="panel bi-section"><div className="panel-heading"><div><div className="eyebrow">PRODUCT PERFORMANCE</div><h2>Top products by net sales</h2></div></div>
          {report.topProducts.length ? <div className="bi-product-list">{report.topProducts.map((product) => <div className="bi-product-row" key={product.productId}><div className="bi-product-label"><strong>{product.name}</strong><small>{(product.quantitySoldMicros / 1e6).toFixed(2)} sold · {(product.quantityReturnedMicros / 1e6).toFixed(2)} returned</small></div><div className="bi-product-track"><i style={{ width: `${Math.max(0, product.netSalesMinor / maxProduct * 100)}%` }} /></div><strong>{money(product.netSalesMinor)}</strong></div>)}</div> : <p className="helper-text">No product sales in this period.</p>}
        </section>
        <section className="panel bi-section"><div className="panel-heading"><div><div className="eyebrow">BRANCH COMPARISON</div><h2>Store performance</h2></div></div>
          {report.stores.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Store</th><th>Transactions</th><th>Sales</th><th>Refunds</th><th>Net sales</th><th>Expenses</th></tr></thead><tbody>{report.stores.map((store) => <tr key={store.storeId}><td><strong>{store.storeName}</strong><small>{store.storeCode}</small></td><td>{store.salesCount}</td><td>{money(store.salesMinor)}</td><td>{money(store.refundsMinor)}</td><td>{money(store.netSalesMinor)}</td><td>{money(store.expensesMinor)}</td></tr>)}</tbody></table></div> : <p className="helper-text">No accessible stores found.</p>}
        </section>
        <div className="report-breakdowns bi-two-col">
          <section className="panel"><div className="eyebrow">INVENTORY HEALTH</div><h2>Current stock snapshot</h2><div className="breakdown-row"><span>Product/store balances</span><strong>{report.inventory.productStoreBalances}</strong></div><div className="breakdown-row"><span>Units on hand</span><strong>{(report.inventory.unitsOnHandMicros / 1e6).toFixed(2)}</strong></div><div className="breakdown-row"><span>Below reorder point</span><strong>{report.inventory.lowStockCount}</strong></div><div className="breakdown-row"><span>Out of stock</span><strong>{report.inventory.outOfStockCount}</strong></div><p className="helper-text">{report.inventory.note}</p></section>
          <section className="panel"><div className="eyebrow">PURCHASING & PAYABLES</div><h2>Supplier commitments</h2><div className="breakdown-row"><span>Purchase orders created</span><strong>{report.purchasing.purchaseOrderCount}</strong></div><div className="breakdown-row"><span>Open purchase orders</span><strong>{report.purchasing.openPurchaseOrders}</strong></div><div className="breakdown-row"><span>Remaining PO value</span><strong>{money(report.purchasing.outstandingPurchaseOrderValueMinor)}</strong></div><div className="breakdown-row"><span>Supplier invoice outstanding</span><strong>{money(report.purchasing.supplierOutstandingMinor)}</strong></div><p className="helper-text">Supplier invoice outstanding is a current balance snapshot, not limited to the selected date range.</p></section>
        </div>
        <div className="bi-disclaimer"><strong>How to read estimated profit:</strong> {report.profitability.note} Inventory health is a current stock snapshot, while sales and expense metrics use the selected period.</div>
      </>}
    </>}
  </DashboardShell>;
}
