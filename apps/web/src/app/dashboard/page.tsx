"use client";

import { useCallback, useEffect, useState } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Summary = {
  businessDate: string;
  session: { status: string; openedAt: string; closedAt: string | null } | null;
  salesCount: number; subtotalMinor: number; discountMinor: number; taxMinor: number;
  salesTotalMinor: number; refundsTotalMinor: number; netSalesMinor: number;
  expensesTotalMinor: number; expenseCount: number; returnCount: number;
  cashSalesMinor: number; cashRefundsMinor: number; expectedCashMinor: number;
  closingCashCountedMinor: number | null; cashVarianceMinor: number | null;
  paymentBreakdown: Array<{ method: string; amountMinor: number }>;
  expenseBreakdown: Array<{ category: string; amountMinor: number }>;
  topProducts: Array<{ productId: string; name: string; quantitySoldMicros: number; quantityReturnedMicros: number; salesMinor: number; refundsMinor: number }>;
};
const money = (minor: number) => `₹${(minor / 100).toFixed(2)}`;
const quickLinks = [
  { title: "Open the store day", detail: "Record opening float and start the day's operations.", href: "/operations", number: "01" },
  { title: "Add products", detail: "Create the catalogue and barcode identifiers.", href: "/products", number: "02" },
  { title: "Receive stock", detail: "Record supplier deliveries and update inventory.", href: "/purchasing", number: "03" },
  { title: "Start checkout", detail: "Create a sale using server-verified catalogue prices.", href: "/pos", number: "04" }
];

export default function DashboardPage() {
  const { businessId, storeId, permissions } = useBusinessContext();
  const [date, setDate] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!businessId || !storeId || !permissions.includes("reports.read")) { setSummary(null); return; }
    setLoading(true); setError("");
    try {
      const query = date ? `?date=${encodeURIComponent(date)}` : "";
      const result = await apiRequest<{ summary: Summary }>(`/reports/daily-summary${query}`, { businessId, storeId });
      setSummary(result.summary);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load daily report."); }
    finally { setLoading(false); }
  }, [businessId, storeId, date, permissions]);
  useEffect(() => { load(); }, [load]);

  return <DashboardShell title="Overview" description="Your store's operational workspace and daily performance.">
    <div className="dashboard-welcome"><div><div className="eyebrow light">BUSINESS WORKSPACE</div><h2>Good operations start<br />with reliable records.</h2><p>Sales, inventory, customers and daily cash operations in one place.</p></div><div className="welcome-symbol">B<span>OS</span></div></div>
    <div className="section-heading"><div><div className="eyebrow">DAILY PERFORMANCE</div><h2>Store summary</h2></div><div className="report-controls"><label><span>Business date</span><input type="date" value={date || summary?.businessDate || ""} onChange={(e) => setDate(e.target.value)} /></label><button className="secondary-button" onClick={load} disabled={loading}>Refresh</button></div></div>
    {error && <div className="inline-error">{error}</div>}
    {!permissions.includes("reports.read") && <div className="panel"><p className="helper-text">Daily reporting access is not assigned to your role.</p></div>}
    {summary && <><div className="report-status"><span className={summary.session?.status === "open" ? "status-dot open" : "status-dot"} />{summary.session ? `Store day ${summary.session.status}` : "No store-day session recorded"} · {summary.businessDate}</div>
      <div className="metric-grid report-metrics">
        <div className="metric-card"><span>Sales total</span><strong>{money(summary.salesTotalMinor)}</strong><small>{summary.salesCount} sales</small></div>
        <div className="metric-card"><span>Refunds</span><strong>{money(summary.refundsTotalMinor)}</strong><small>{summary.returnCount} returns</small></div>
        <div className="metric-card"><span>Net sales</span><strong>{money(summary.netSalesMinor)}</strong><small>After recorded refunds</small></div>
        <div className="metric-card"><span>Expenses</span><strong>{money(summary.expensesTotalMinor)}</strong><small>{summary.expenseCount} expense records</small></div>
        <div className="metric-card"><span>Expected cash</span><strong>{money(summary.expectedCashMinor)}</strong><small>Drawer ledger</small></div>
        <div className="metric-card"><span>Cash variance</span><strong>{summary.cashVarianceMinor === null ? "—" : money(summary.cashVarianceMinor)}</strong><small>{summary.closingCashCountedMinor === null ? "Not yet counted" : `Counted ${money(summary.closingCashCountedMinor)}`}</small></div>
      </div>
      <div className="report-breakdowns">
        <section className="panel"><div className="eyebrow">PAYMENT MIX</div><h2>Collected by method</h2>{summary.paymentBreakdown.length ? summary.paymentBreakdown.map((row) => <div className="breakdown-row" key={row.method}><span>{row.method.replaceAll("_", " ")}</span><strong>{money(row.amountMinor)}</strong></div>) : <p className="helper-text">No payments recorded for this business date.</p>}</section>
        <section className="panel"><div className="eyebrow">EXPENSE MIX</div><h2>Expenses by category</h2>{summary.expenseBreakdown.length ? summary.expenseBreakdown.map((row) => <div className="breakdown-row" key={row.category}><span>{row.category}</span><strong>{money(row.amountMinor)}</strong></div>) : <p className="helper-text">No expenses recorded for this business date.</p>}</section>
      </div>
      <section className="panel section-gap"><div className="eyebrow">PRODUCT PERFORMANCE</div><h2>Top products</h2>{summary.topProducts.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Product</th><th>Qty sold</th><th>Qty returned</th><th>Sales</th></tr></thead><tbody>{summary.topProducts.map((product) => <tr key={product.productId}><td><strong>{product.name}</strong></td><td>{(product.quantitySoldMicros / 1e6).toFixed(3)}</td><td>{(product.quantityReturnedMicros / 1e6).toFixed(3)}</td><td>{money(product.salesMinor)}</td></tr>)}</tbody></table></div> : <p className="helper-text">No product sales for this business date.</p>}</section>
    </>}
    <div className="section-heading"><div><div className="eyebrow">GETTING STARTED</div><h2>Core workflows</h2></div><span className="muted">Initial retail foundation</span></div>
    <div className="quick-grid">{quickLinks.map((item) => <a className="quick-card" href={item.href} key={item.number}><span className="quick-number">{item.number}</span><h3>{item.title}</h3><p>{item.detail}</p><span className="quick-arrow">Open workflow →</span></a>)}</div>
    <div className="notice-panel"><strong>Development environment</strong><p>This application is still under development. Do not use it to process live customer transactions or maintain production stock/accounting records.</p></div>
  </DashboardShell>;
}
