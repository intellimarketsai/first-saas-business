"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Product = { id: string; name: string; sku: string };
type Supplier = { id: string; name: string; phone: string | null; email: string | null };
type Receipt = { id: string; receiptNumber: string; totalCostMinor: number; receivedAt: number };
const money = (minor: number) => `₹${(minor / 100).toFixed(2)}`;

export default function PurchasingPage() {
  const { businessId, storeId, permissions } = useBusinessContext();
  const canManage = permissions.includes("purchasing.manage");
  const [products, setProducts] = useState<Product[]>([]); const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [supplierName, setSupplierName] = useState(""); const [supplierPhone, setSupplierPhone] = useState("");
  const [supplierId, setSupplierId] = useState(""); const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("1"); const [unitCost, setUnitCost] = useState("");
  const [error, setError] = useState(""); const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!businessId || !storeId || !canManage) return;
    const [p, s, r] = await Promise.all([
      apiRequest<{ products: Product[] }>("/products", { businessId }),
      apiRequest<{ suppliers: Supplier[] }>("/suppliers", { businessId }),
      apiRequest<{ receipts: Receipt[] }>("/purchasing/receipts", { businessId, storeId })
    ]);
    setProducts(p.products); setSuppliers(s.suppliers); setReceipts(r.receipts);
    if (!supplierId && s.suppliers[0]) setSupplierId(s.suppliers[0].id);
    if (!productId && p.products[0]) setProductId(p.products[0].id);
  }, [businessId, storeId, supplierId, productId, canManage]);
  useEffect(() => { refresh().catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load purchasing data.")); }, [refresh]);

  async function addSupplier(event: FormEvent) {
    event.preventDefault(); setError(""); setLoading(true);
    try {
      const result = await apiRequest<{ supplier: Supplier }>("/suppliers", { method: "POST", businessId, body: { name: supplierName, phone: supplierPhone || null } });
      setSupplierName(""); setSupplierPhone(""); setSupplierId(result.supplier.id); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to add supplier."); }
    finally { setLoading(false); }
  }

  async function receive(event: FormEvent) {
    event.preventDefault(); setError(""); setLoading(true);
    try {
      await apiRequest("/purchasing/receipts", {
        method: "POST", businessId, storeId,
        body: {
          supplierId, idempotencyKey: crypto.randomUUID(),
          items: [{ productId, quantityMicros: Math.round(Number(qty) * 1_000_000), unitCostMinor: Math.round(Number(unitCost) * 100) }]
        }
      });
      setQty("1"); setUnitCost(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to receive goods."); }
    finally { setLoading(false); }
  }

  return <DashboardShell title="Purchasing" description="Manage suppliers and record goods physically received at this store.">
    {!canManage ? <div className="panel"><p className="helper-text">Your role does not have purchasing management access.</p></div> : <div className="module-layout">
      <section className="panel form-panel"><div className="eyebrow">SUPPLIER DIRECTORY</div><h2>Add supplier</h2><form onSubmit={addSupplier}>
        <label className="field"><span>Supplier name</span><input required value={supplierName} onChange={(e) => setSupplierName(e.target.value)} /></label>
        <label className="field"><span>Phone (optional)</span><input value={supplierPhone} onChange={(e) => setSupplierPhone(e.target.value)} /></label>
        <button className="secondary-button full-width" disabled={loading}>Save supplier</button>
      </form>
      <div className="divider-line" /><div className="eyebrow">RECEIVE STOCK</div><h2>New goods receipt</h2><form onSubmit={receive}>
        <label className="field"><span>Supplier</span><select required value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">Select supplier</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="field"><span>Product</span><select required value={productId} onChange={(e) => setProductId(e.target.value)}><option value="">Select product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label>
        <div className="form-row"><label className="field"><span>Quantity</span><input type="number" min="0.001" step="0.001" required value={qty} onChange={(e) => setQty(e.target.value)} /></label><label className="field"><span>Unit cost (₹)</span><input type="number" min="0" step="0.01" required value={unitCost} onChange={(e) => setUnitCost(e.target.value)} /></label></div>
        <button className="primary-button" disabled={loading || !supplierId || !productId}>{loading ? "Saving…" : "Receive goods"}</button>
      </form></section>
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">RECEIVING HISTORY</div><h2>Goods receipts</h2></div><span className="count-chip">{receipts.length}</span></div>
        {error && <div className="inline-error">{error}</div>}
        {receipts.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Receipt</th><th>Total cost</th><th>Received</th></tr></thead><tbody>{receipts.map((r) => <tr key={r.id}><td><strong>{r.receiptNumber}</strong></td><td>{money(r.totalCostMinor)}</td><td>{new Date(r.receivedAt).toLocaleString()}</td></tr>)}</tbody></table></div> : <div className="empty-state"><h3>No receipts yet</h3><p>Supplier deliveries recorded here increase the store's stock balance.</p></div>}
      </section>
    </div>}
  </DashboardShell>;
}
