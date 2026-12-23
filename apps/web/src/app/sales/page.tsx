"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Sale = { id: string; receiptNumber: string; totalMinor: number; subtotalMinor: number; taxMinor: number; createdAt: number };
type SaleItem = { id: string; productNameSnapshot: string; productSkuSnapshot: string; quantityMicros: number; lineTotalMinor: number };
type SaleDetail = { sale: Sale; items: SaleItem[]; payments: Array<{ method: string; amountMinor: number; reference: string | null }> };
type ReturnRecord = { id: string; returnNumber: string; returnType: string; refundTotalMinor: number; items: Array<{ saleItemId: string; quantityMicros: number; refundMinor: number; restock: boolean }>; refunds: Array<{ method: string; amountMinor: number }> };
const money = (minor: number) => `₹${(minor / 100).toFixed(2)}`;
const roundHalfUp = (n: number, d: number) => Math.floor((n + d / 2) / d);

export default function SalesPage() {
  const { businessId, storeId, permissions } = useBusinessContext();
  const canRefund = permissions.includes("pos.refund");
  const canVoid = permissions.includes("pos.void");
  const [sales, setSales] = useState<Sale[]>([]);
  const [selected, setSelected] = useState<SaleDetail | null>(null);
  const [returns, setReturns] = useState<ReturnRecord[]>([]);
  const [returnQty, setReturnQty] = useState<Record<string, string>>({});
  const [restock, setRestock] = useState<Record<string, boolean>>({});
  const [refundMethod, setRefundMethod] = useState("cash");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!businessId || !storeId) return;
    const result = await apiRequest<{ sales: Sale[] }>("/sales", { businessId, storeId });
    setSales(result.sales);
  }, [businessId, storeId]);
  useEffect(() => { refresh().catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load sales.")); }, [refresh]);

  async function openSale(id: string) {
    setError("");
    try {
      const [detail, returnResult] = await Promise.all([
        apiRequest<SaleDetail>(`/sales/${id}`, { businessId, storeId }),
        apiRequest<{ returns: ReturnRecord[] }>(`/sales/${id}/returns`, { businessId, storeId })
      ]);
      setSelected(detail);
      setReturns(returnResult.returns);
      setReturnQty(Object.fromEntries(detail.items.map((item) => [item.id, "0"])));
      setRestock(Object.fromEntries(detail.items.map((item) => [item.id, false])));
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load receipt."); }
  }

  const returnPreview = useMemo(() => {
    if (!selected) return { lines: [], total: 0 };
    const lines = selected.items.flatMap((item) => {
      const previous = returns.flatMap((r) => r.items).filter((row) => row.saleItemId === item.id);
      const alreadyQty = previous.reduce((sum, row) => sum + row.quantityMicros, 0);
      const alreadyRefund = previous.reduce((sum, row) => sum + row.refundMinor, 0);
      const remainingQty = item.quantityMicros - alreadyQty;
      const remainingRefund = item.lineTotalMinor - alreadyRefund;
      const qty = Math.round(Number(returnQty[item.id] || "0") * 1_000_000);
      if (!qty || qty < 0 || qty > remainingQty) return [];
      const amount = qty === remainingQty ? remainingRefund : Math.min(remainingRefund, roundHalfUp(item.lineTotalMinor * qty, item.quantityMicros));
      return [{ item, qty, amount }];
    });
    return { lines, total: lines.reduce((sum, line) => sum + line.amount, 0) };
  }, [selected, returns, returnQty]);

  async function submitReturn() {
    if (!selected || !returnPreview.lines.length) return;
    setError(""); setLoading(true);
    try {
      const items = returnPreview.lines.map(({ item, qty }) => ({
        saleItemId: item.id, quantityMicros: qty, restock: Boolean(restock[item.id])
      }));
      const refunds = returnPreview.total > 0 ? [{ method: refundMethod, amountMinor: returnPreview.total }] : [];
      await apiRequest(`/sales/${selected.sale.id}/returns`, {
        method: "POST", businessId, storeId,
        body: { idempotencyKey: crypto.randomUUID(), reason: reason || null, items, refunds }
      });
      setReason("");
      await openSale(selected.sale.id);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to process return."); }
    finally { setLoading(false); }
  }


  async function voidSale() {
    if (!selected || !canVoid || returns.length > 0) return;
    if (!window.confirm(`Void receipt ${selected.sale.receiptNumber} and refund ${money(selected.sale.totalMinor)}? This reverses all items and cannot be undone.`)) return;
    setError(""); setLoading(true);
    try {
      await apiRequest(`/sales/${selected.sale.id}/void`, {
        method: "POST", businessId, storeId,
        body: {
          idempotencyKey: crypto.randomUUID(),
          reason: reason || "Full sale void",
          refunds: selected.payments.map((payment) => ({ method: payment.method, amountMinor: payment.amountMinor, reference: payment.reference }))
        }
      });
      setReason("");
      await openSale(selected.sale.id);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to void sale."); }
    finally { setLoading(false); }
  }

  return <DashboardShell title="Sales & returns" description="Review completed sales, receipts and controlled return workflows.">
    {error && <div className="inline-error">{error}</div>}
    <div className="sales-layout">
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">STORE HISTORY</div><h2>Completed sales</h2></div><span className="count-chip">{sales.length}</span></div>
        {sales.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Receipt</th><th>Total</th><th>Date</th><th></th></tr></thead><tbody>{sales.map((sale) => <tr key={sale.id}><td><strong>{sale.receiptNumber}</strong></td><td>{money(sale.totalMinor)}</td><td>{new Date(sale.createdAt).toLocaleString()}</td><td><button className="link-button" onClick={() => openSale(sale.id)}>View</button></td></tr>)}</tbody></table></div> : <div className="empty-state"><h3>No sales recorded</h3><p>Completed POS transactions will appear here.</p></div>}
      </section>
      <section className="panel"><div className="eyebrow">RECEIPT DETAIL</div><h2>{selected?.sale.receiptNumber || "Select a sale"}</h2>
        {selected && returns.some((row) => row.returnType === "void") && <div className="report-status"><span className="status-dot" />Sale voided · original receipt retained</div>}
        {selected ? <>
          <div className="receipt-lines">{selected.items.map((item) => <div className="receipt-line" key={item.id}><div><strong>{item.productNameSnapshot}</strong><small>{item.productSkuSnapshot} · {(item.quantityMicros / 1e6).toFixed(3)} qty</small></div><strong>{money(item.lineTotalMinor)}</strong></div>)}</div>
          <div className="receipt-total"><span>Total</span><strong>{money(selected.sale.totalMinor)}</strong></div>
          <div className="eyebrow receipt-subhead">PAYMENT ALLOCATIONS</div>{selected.payments.map((payment, index) => <div className="receipt-line" key={index}><span>{payment.method}{payment.reference ? ` · ${payment.reference}` : ""}</span><strong>{money(payment.amountMinor)}</strong></div>)}
          {canRefund && <><div className="divider-line" /><div className="eyebrow">RETURNS & REFUNDS</div>
          {returns.length > 0 && <div className="return-history">{returns.map((r) => <div className="receipt-line" key={r.id}><span><strong>{r.returnNumber}</strong><small>{r.returnType === "void" ? "Full sale void" : `${r.items.reduce((sum, item) => sum + item.quantityMicros, 0) / 1e6} units returned`}</small></span><strong>{money(r.refundTotalMinor)}</strong></div>)}</div>}
          <div className="return-form">
            <h3>Process a return</h3>
            {selected.items.map((item) => {
              const prior = returns.flatMap((r) => r.items).filter((row) => row.saleItemId === item.id);
              const remaining = Math.max(0, item.quantityMicros - prior.reduce((sum, row) => sum + row.quantityMicros, 0));
              return <div className="return-item" key={item.id}><div><strong>{item.productNameSnapshot}</strong><small>{(remaining / 1e6).toFixed(3)} remaining · {money(item.lineTotalMinor)} original line</small></div><input aria-label={`Return quantity for ${item.productNameSnapshot}`} type="number" min="0" max={remaining / 1e6} step="0.001" value={returnQty[item.id] ?? "0"} onChange={(e) => setReturnQty((current) => ({ ...current, [item.id]: e.target.value }))} /><label className="check-field"><input type="checkbox" checked={Boolean(restock[item.id])} onChange={(e) => setRestock((current) => ({ ...current, [item.id]: e.target.checked }))} /> Restock</label></div>;
            })}
            <label className="field"><span>Return reason (optional)</span><input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></label>
            {returnPreview.total > 0 && <label className="field"><span>Refund method</span><select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select></label>}
            <div className="receipt-total"><span>Calculated refund</span><strong>{money(returnPreview.total)}</strong></div>
            <button className="secondary-button full-width" disabled={loading || !returnPreview.lines.length} onClick={submitReturn}>{loading ? "Processing…" : "Record return"}</button>
            <p className="helper-text">Restock only items that passed inspection. Cash refunds require sufficient cash in the open drawer. Provider-side refunds are not initiated by this screen.</p>
          </div></>}
          {canVoid && <><div className="divider-line" /><div className="void-section">
            <div className="eyebrow">MANAGER CONTROL</div><h3>Void entire sale</h3>
            <p className="helper-text">This creates an immutable reversal, restocks every original item and records a full-value refund. A sale with any prior return cannot be voided.</p>
            <p className="helper-text">Refund allocations mirror the original payment methods and amounts.</p>
            <button className="secondary-button full-width" disabled={loading || returns.length > 0} onClick={voidSale}>{loading ? "Processing…" : `Void sale · ${money(selected.sale.totalMinor)} refund`}</button>
            {returns.length > 0 && <p className="helper-text">This sale already has a return or void record and cannot be voided.</p>}
          </div></>}
        </> : <div className="empty-state"><p>Choose a receipt to inspect its line and payment snapshots.</p></div>}
      </section>
    </div>
  </DashboardShell>;
}
