"use client";

import { useCallback, useEffect, useState } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Sale = { id: string; receiptNumber: string; totalMinor: number; subtotalMinor: number; taxMinor: number; createdAt: number };
type SaleDetail = { sale: Sale; items: Array<{ id: string; productNameSnapshot: string; productSkuSnapshot: string; quantityMicros: number; lineTotalMinor: number }>; payments: Array<{ method: string; amountMinor: number; reference: string | null }> };
const money = (minor: number) => `₹${(minor / 100).toFixed(2)}`;

export default function SalesPage() {
  const { businessId, storeId } = useBusinessContext();
  const [sales, setSales] = useState<Sale[]>([]); const [selected, setSelected] = useState<SaleDetail | null>(null);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    if (!businessId || !storeId) return;
    const result = await apiRequest<{ sales: Sale[] }>("/sales", { businessId, storeId });
    setSales(result.sales);
  }, [businessId, storeId]);
  useEffect(() => { refresh().catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load sales.")); }, [refresh]);

  async function openSale(id: string) {
    setError("");
    try { const result = await apiRequest<SaleDetail>(`/sales/${id}`, { businessId, storeId }); setSelected(result); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to load receipt."); }
  }

  return <DashboardShell title="Sales & receipts" description="Review completed sales and their recorded payment allocations.">
    {error && <div className="inline-error">{error}</div>}
    <div className="sales-layout">
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">STORE HISTORY</div><h2>Completed sales</h2></div><span className="count-chip">{sales.length}</span></div>
        {sales.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Receipt</th><th>Total</th><th>Date</th><th></th></tr></thead><tbody>{sales.map((sale) => <tr key={sale.id}><td><strong>{sale.receiptNumber}</strong></td><td>{money(sale.totalMinor)}</td><td>{new Date(sale.createdAt).toLocaleString()}</td><td><button className="link-button" onClick={() => openSale(sale.id)}>View</button></td></tr>)}</tbody></table></div> : <div className="empty-state"><h3>No sales recorded</h3><p>Completed POS transactions will appear here.</p></div>}
      </section>
      <section className="panel"><div className="eyebrow">RECEIPT DETAIL</div><h2>{selected?.sale.receiptNumber || "Select a sale"}</h2>
        {selected ? <><div className="receipt-lines">{selected.items.map((item) => <div className="receipt-line" key={item.id}><div><strong>{item.productNameSnapshot}</strong><small>{item.productSkuSnapshot} · {(item.quantityMicros / 1e6).toFixed(3)} qty</small></div><strong>{money(item.lineTotalMinor)}</strong></div>)}</div><div className="receipt-total"><span>Total</span><strong>{money(selected.sale.totalMinor)}</strong></div><div className="eyebrow receipt-subhead">PAYMENT ALLOCATIONS</div>{selected.payments.map((payment, index) => <div className="receipt-line" key={index}><span>{payment.method}{payment.reference ? ` · ${payment.reference}` : ""}</span><strong>{money(payment.amountMinor)}</strong></div>)}</> : <div className="empty-state"><p>Choose a receipt to inspect its line and payment snapshots.</p></div>}
      </section>
    </div>
  </DashboardShell>;
}
