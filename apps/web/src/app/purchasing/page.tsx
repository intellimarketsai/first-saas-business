"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Product = { id: string; name: string; sku: string };
type Supplier = { id: string; name: string; phone: string | null; email: string | null };
type Receipt = { id: string; supplierId: string; receiptNumber: string; totalCostMinor: number; receivedAt: number };
type PurchaseOrder = { id:string;orderNumber:string;supplierId:string;supplierName:string;status:string;expectedDeliveryDate:string|null;totalCostMinor:number;items:Array<{id:string;productId:string;productNameSnapshot:string;orderedQuantityMicros:number;receivedQuantityMicros:number;unitCostMinor:number}> };
type SupplierInvoice = { id: string; supplierId: string; supplierName: string; invoiceNumber: string; totalMinor: number; paidMinor: number; balanceDueMinor: number; dueDate: string | null; goodsReceiptId: string | null };
const money = (minor: number) => `₹${(minor / 100).toFixed(2)}`;

export default function PurchasingPage() {
  const { businessId, storeId, permissions } = useBusinessContext();
  const canManage = permissions.includes("purchasing.manage");
  const [products, setProducts] = useState<Product[]>([]); const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]); const [orders,setOrders]=useState<PurchaseOrder[]>([]);
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);
  const [invoiceSupplierId, setInvoiceSupplierId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceTotal, setInvoiceTotal] = useState("");
  const [invoiceDueDate, setInvoiceDueDate] = useState("");
  const [invoiceReceiptId, setInvoiceReceiptId] = useState("");
  const [paymentInvoiceId, setPaymentInvoiceId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("bank_transfer");
  const [paymentReference, setPaymentReference] = useState("");
  const [supplierName, setSupplierName] = useState(""); const [supplierPhone, setSupplierPhone] = useState("");
  const [supplierId, setSupplierId] = useState(""); const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("1"); const [unitCost, setUnitCost] = useState(""); const [poQty,setPoQty]=useState("1"); const [poUnitCost,setPoUnitCost]=useState(""); const [poDeliveryDate,setPoDeliveryDate]=useState(""); const [selectedOrderId,setSelectedOrderId]=useState("");
  const [error, setError] = useState(""); const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!businessId || !storeId || !canManage) return;
    const [p, s, r, invoiceResult, orderResult] = await Promise.all([
      apiRequest<{ products: Product[] }>("/products", { businessId }),
      apiRequest<{ suppliers: Supplier[] }>("/suppliers", { businessId }),
      apiRequest<{ receipts: Receipt[] }>("/purchasing/receipts", { businessId, storeId }),
      apiRequest<{ invoices: SupplierInvoice[] }>("/supplier-invoices", { businessId, storeId }), apiRequest<{orders:PurchaseOrder[]}>("/purchasing/orders",{businessId,storeId})
    ]);
    setProducts(p.products); setSuppliers(s.suppliers); setReceipts(r.receipts); setInvoices(invoiceResult.invoices); setOrders(orderResult.orders);
    if (!invoiceSupplierId && s.suppliers[0]) setInvoiceSupplierId(s.suppliers[0].id);
    const openInvoices = invoiceResult.invoices.filter((invoice) => invoice.balanceDueMinor > 0);
    if (!openInvoices.some((invoice) => invoice.id === paymentInvoiceId)) {
      setPaymentInvoiceId(openInvoices[0]?.id ?? "");
      setPaymentAmount(openInvoices[0] ? (openInvoices[0].balanceDueMinor / 100).toFixed(2) : "");
    }
    if (!supplierId && s.suppliers[0]) setSupplierId(s.suppliers[0].id);
    if (!productId && p.products[0]) setProductId(p.products[0].id);
  }, [businessId, storeId, supplierId, productId, invoiceSupplierId, paymentInvoiceId, canManage]);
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
          supplierId, purchaseOrderId:selectedOrderId || null, idempotencyKey: crypto.randomUUID(),
          items: [{ productId, quantityMicros: Math.round(Number(qty) * 1_000_000), unitCostMinor: Math.round(Number(unitCost) * 100) }]
        }
      });
      setQty("1"); setUnitCost(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to receive goods."); }
    finally { setLoading(false); }
  }


  async function createOrder(event:FormEvent){event.preventDefault();setError("");setLoading(true);try{await apiRequest("/purchasing/orders",{method:"POST",businessId,storeId,body:{supplierId,expectedDeliveryDate:poDeliveryDate||null,idempotencyKey:crypto.randomUUID(),items:[{productId,quantityMicros:Math.round(Number(poQty)*1_000_000),unitCostMinor:Math.round(Number(poUnitCost)*100)}]}});setPoQty("1");setPoUnitCost("");setPoDeliveryDate("");await refresh();}catch(e){setError(e instanceof Error?e.message:"Unable to create purchase order.");}finally{setLoading(false);}}
  async function approveOrder(id:string){setError("");setLoading(true);try{await apiRequest(`/purchasing/orders/${id}/approve`,{method:"POST",businessId,storeId});await refresh();}catch(e){setError(e instanceof Error?e.message:"Unable to approve purchase order.");}finally{setLoading(false);}}

  async function createInvoice(event: FormEvent) {
    event.preventDefault(); setError(""); setLoading(true);
    try {
      await apiRequest("/supplier-invoices", {
        method: "POST", businessId, storeId,
        body: {
          supplierId: invoiceSupplierId, invoiceNumber, totalMinor: Math.round(Number(invoiceTotal) * 100),
          dueDate: invoiceDueDate || null, goodsReceiptId: invoiceReceiptId || null,
          idempotencyKey: crypto.randomUUID()
        }
      });
      setInvoiceNumber(""); setInvoiceTotal(""); setInvoiceDueDate(""); setInvoiceReceiptId("");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to record supplier invoice."); }
    finally { setLoading(false); }
  }

  async function payInvoice(event: FormEvent) {
    event.preventDefault(); setError(""); setLoading(true);
    try {
      await apiRequest(`/supplier-invoices/${paymentInvoiceId}/payments`, {
        method: "POST", businessId, storeId,
        body: { amountMinor: Math.round(Number(paymentAmount) * 100), paymentMethod, reference: paymentReference || null, idempotencyKey: crypto.randomUUID() }
      });
      setPaymentAmount(""); setPaymentReference(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to record supplier payment."); }
    finally { setLoading(false); }
  }

  return <DashboardShell title="Purchasing" description="Manage suppliers and record goods physically received at this store.">
    {!canManage ? <div className="panel"><p className="helper-text">Your role does not have purchasing management access.</p></div> : <div className="module-layout">
      <section className="panel form-panel"><div className="eyebrow">SUPPLIER DIRECTORY</div><h2>Add supplier</h2><form onSubmit={addSupplier}>
        <label className="field"><span>Supplier name</span><input required value={supplierName} onChange={(e) => setSupplierName(e.target.value)} /></label>
        <label className="field"><span>Phone (optional)</span><input value={supplierPhone} onChange={(e) => setSupplierPhone(e.target.value)} /></label>
        <button className="secondary-button full-width" disabled={loading}>Save supplier</button>
      </form>
      <div className="divider-line" /><div className="eyebrow">PURCHASE ORDERS</div><h2>Create purchase order</h2><form onSubmit={createOrder}>
        <label className="field"><span>Supplier</span><select required value={supplierId} onChange={(e)=>setSupplierId(e.target.value)}><option value="">Select supplier</option>{suppliers.map((s)=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="field"><span>Product</span><select required value={productId} onChange={(e)=>setProductId(e.target.value)}><option value="">Select product</option>{products.map((p)=><option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label>
        <div className="form-row"><label className="field"><span>Order quantity</span><input type="number" min="0.001" step="0.001" required value={poQty} onChange={(e)=>setPoQty(e.target.value)}/></label><label className="field"><span>Unit cost (₹)</span><input type="number" min="0" step="0.01" required value={poUnitCost} onChange={(e)=>setPoUnitCost(e.target.value)}/></label></div>
        <label className="field"><span>Expected delivery</span><input type="date" value={poDeliveryDate} onChange={(e)=>setPoDeliveryDate(e.target.value)}/></label><button className="secondary-button full-width" disabled={loading||!supplierId||!productId}>Save draft purchase order</button>
      </form><div className="divider-line"/><div className="eyebrow">PURCHASE ORDER REGISTER</div>
      {orders.length?orders.map((o)=><div className="receipt-meta" key={o.id}><div><strong>{o.orderNumber}</strong><small>{o.supplierName} · {o.status.replace("_"," ")} · {money(o.totalCostMinor)}</small><small>{o.items.map((i)=>`${i.productNameSnapshot} ${(i.receivedQuantityMicros/1_000_000).toFixed(3)}/${(i.orderedQuantityMicros/1_000_000).toFixed(3)}`).join(" · ")}</small></div>{o.status==="draft"&&<button type="button" className="secondary-button" disabled={loading} onClick={()=>approveOrder(o.id)}>Approve</button>}</div>):<p className="helper-text">No purchase orders yet.</p>}
      <div className="divider-line" /><div className="eyebrow">RECEIVE STOCK</div><h2>New goods receipt</h2><form onSubmit={receive}><label className="field"><span>Against purchase order (optional)</span><select value={selectedOrderId} onChange={(e)=>{const id=e.target.value;setSelectedOrderId(id);const order=orders.find((o)=>o.id===id);if(order){setSupplierId(order.supplierId);const line=order.items.find((i)=>i.receivedQuantityMicros<i.orderedQuantityMicros);if(line){setProductId(line.productId);setQty(((line.orderedQuantityMicros-line.receivedQuantityMicros)/1_000_000).toString());setUnitCost((line.unitCostMinor/100).toFixed(2));}}}}><option value="">Direct receipt (no PO)</option>{orders.filter((o)=>["approved","partially_received"].includes(o.status)).map((o)=><option key={o.id} value={o.id}>{o.orderNumber} · {o.supplierName}</option>)}</select></label>
        <label className="field"><span>Supplier</span><select required value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">Select supplier</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="field"><span>Product</span><select required value={productId} onChange={(e) => setProductId(e.target.value)}><option value="">Select product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label>
        <div className="form-row"><label className="field"><span>Quantity</span><input type="number" min="0.001" step="0.001" required value={qty} onChange={(e) => setQty(e.target.value)} /></label><label className="field"><span>Unit cost (₹)</span><input type="number" min="0" step="0.01" required value={unitCost} onChange={(e) => setUnitCost(e.target.value)} /></label></div>
        <button className="primary-button" disabled={loading || !supplierId || !productId}>{loading ? "Saving…" : "Receive goods"}</button>
      </form>
      <div className="divider-line" /><div className="eyebrow">ACCOUNTS PAYABLE</div><h2>Record supplier invoice</h2>
      <form onSubmit={createInvoice}>
        <label className="field"><span>Supplier</span><select required value={invoiceSupplierId} onChange={(e) => setInvoiceSupplierId(e.target.value)}><option value="">Select supplier</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="field"><span>Supplier invoice number</span><input required value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} maxLength={100} /></label>
        <label className="field"><span>Invoice total (₹)</span><input type="number" min="0.01" step="0.01" required value={invoiceTotal} onChange={(e) => setInvoiceTotal(e.target.value)} /></label>
        <label className="field"><span>Due date (optional)</span><input type="date" value={invoiceDueDate} onChange={(e) => setInvoiceDueDate(e.target.value)} /></label>
        <label className="field"><span>Link goods receipt (optional)</span><select value={invoiceReceiptId} onChange={(e) => setInvoiceReceiptId(e.target.value)}><option value="">No receipt link</option>{receipts.filter((r) => !invoiceSupplierId || r.supplierId === invoiceSupplierId).map((r) => <option key={r.id} value={r.id}>{r.receiptNumber}</option>)}</select></label>
        <button className="secondary-button full-width" disabled={loading || !invoiceSupplierId}>Record invoice</button>
      </form>
      <div className="divider-line" /><div className="eyebrow">PAY SUPPLIER</div><h2>Record payment</h2>
      <form onSubmit={payInvoice}>
        <label className="field"><span>Open invoice</span><select required value={paymentInvoiceId} onChange={(e) => { setPaymentInvoiceId(e.target.value); const invoice = invoices.find((row) => row.id === e.target.value); setPaymentAmount(invoice ? (invoice.balanceDueMinor / 100).toFixed(2) : ""); }}><option value="">Select invoice</option>{invoices.filter((invoice) => invoice.balanceDueMinor > 0).map((invoice) => <option key={invoice.id} value={invoice.id}>{invoice.supplierName} · {invoice.invoiceNumber} · {money(invoice.balanceDueMinor)} due</option>)}</select></label>
        <label className="field"><span>Payment amount (₹)</span><input type="number" min="0.01" step="0.01" required value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} /></label>
        <label className="field"><span>Payment method</span><select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option><option value="cash">Cash</option><option value="card">Card</option><option value="other">Other</option></select></label>
        <label className="field"><span>Reference (optional)</span><input value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} maxLength={160} /></label>
        <button className="primary-button" disabled={loading || !paymentInvoiceId}>Record payment</button>
      </form></section>
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">RECEIVING HISTORY</div><h2>Goods receipts</h2></div><span className="count-chip">{receipts.length}</span></div>
        {error && <div className="inline-error">{error}</div>}
        {receipts.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Receipt</th><th>Total cost</th><th>Received</th></tr></thead><tbody>{receipts.map((r) => <tr key={r.id}><td><strong>{r.receiptNumber}</strong></td><td>{money(r.totalCostMinor)}</td><td>{new Date(r.receivedAt).toLocaleString()}</td></tr>)}</tbody></table></div> : <div className="empty-state"><h3>No receipts yet</h3><p>Supplier deliveries recorded here increase the store's stock balance.</p></div>}
      </section>
      <section className="panel section-gap"><div className="panel-heading"><div><div className="eyebrow">SUPPLIER PAYABLES</div><h2>Supplier invoices</h2></div><span className="count-chip">{invoices.filter((invoice) => invoice.balanceDueMinor > 0).length} open</span></div>
        {invoices.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Supplier / invoice</th><th>Total</th><th>Paid</th><th>Due</th><th>Due date</th></tr></thead><tbody>{invoices.map((invoice) => <tr key={invoice.id}><td><strong>{invoice.supplierName}</strong><small>{invoice.invoiceNumber}</small></td><td>{money(invoice.totalMinor)}</td><td>{money(invoice.paidMinor)}</td><td><strong>{money(invoice.balanceDueMinor)}</strong></td><td>{invoice.dueDate || "—"}</td></tr>)}</tbody></table></div> : <div className="empty-state"><p>No supplier invoices recorded yet.</p></div>}
      </section>
    </div>}
  </DashboardShell>;
}
