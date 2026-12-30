"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Product = { id: string; sku: string; name: string; baseUnit: string; sellingPriceMinor: number; taxRateBps: number; isActive: boolean };
type Customer = { id: string; name: string; phone: string | null };
type CartLine = { product: Product; quantityMicros: number; discountMinor: number };
type PaymentLine = { method: string; amountMinor: number; cashReceivedMinor?: number; reference?: string };
type InventoryBalance = { productId: string; quantityMicros: number };
type ReceiptData = {
  sale: { receiptNumber: string; createdAt: string | number; subtotalMinor: number; discountMinor: number; taxMinor: number; totalMinor: number };
  items: Array<{ productNameSnapshot: string; productSkuSnapshot: string; quantityMicros: number; unitPriceMinor: number; discountMinor: number; taxMinor: number; lineTotalMinor: number }>;
  payments: Array<{ method: string; amountMinor: number; cashReceivedMinor: number | null; reference?: string | null }>;
};
const roundHalfUp = (n: bigint, d: bigint) => (n + d / BigInt(2)) / d;
const MAX_SAFE_MINOR = BigInt(Number.MAX_SAFE_INTEGER);
function parseMinorInput(raw: string): number | null {
  const value = raw.trim();
  if (!value) return 0;
  if (!/^\d+(?:\.\d{0,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const minor = BigInt(whole) * BigInt(100) + BigInt((fraction + "00").slice(0, 2));
  return minor <= MAX_SAFE_MINOR ? Number(minor) : null;
}
function lineGrossMinor(line: CartLine): bigint {
  return roundHalfUp(BigInt(line.product.sellingPriceMinor) * BigInt(line.quantityMicros), BigInt(1000000));
}
function lineTotalMinor(line: CartLine): bigint {
  const taxable = lineGrossMinor(line) - BigInt(line.discountMinor);
  return taxable + roundHalfUp(taxable * BigInt(line.product.taxRateBps), BigInt(10000));
}
const money = (minor: number) => `₹${(minor / 100).toFixed(2)}`;
const moneyBigInt = (minor: bigint) => {
  const negative = minor < BigInt(0);
  const absolute = negative ? -minor : minor;
  return `₹${negative ? "-" : ""}${absolute / BigInt(100)}.${(absolute % BigInt(100)).toString().padStart(2, "0")}`;
};

export default function PosPage() {
  const { businessId, storeId } = useBusinessContext();
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [balances, setBalances] = useState<InventoryBalance[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [selectedProduct, setSelectedProduct] = useState("");
  const [qty, setQty] = useState("1");
  const [barcode, setBarcode] = useState("");
  const [payments, setPayments] = useState<PaymentLine[]>([{ method: "cash", amountMinor: 0, cashReceivedMinor: 0 }]);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const [receiptData, setReceiptData] = useState<ReceiptData | null>(null);
  const [businessName, setBusinessName] = useState("");
  const [storeName, setStoreName] = useState("");
  const [storeCode, setStoreCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [checkoutKey, setCheckoutKey] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(false);

  const refresh = useCallback(async () => {
    if (!businessId || !storeId) return;
    const [result, customerResult, inventoryResult, businessResult, storeResult] = await Promise.all([
      apiRequest<{ products: Product[] }>("/products", { businessId }),
      apiRequest<{ customers: Customer[] }>("/customers", { businessId }),
      apiRequest<{ balances: InventoryBalance[] }>("/inventory/balances", { businessId, storeId }),
      apiRequest<{ businesses: Array<{ id: string; name: string }> }>("/businesses"),
      apiRequest<{ stores: Array<{ id: string; name: string; code: string }> }>(`/businesses/${businessId}/stores`, { businessId })
    ]);
    const activeProducts = result.products.filter((product) => product.isActive);
    setProducts(activeProducts);
    setCustomers(customerResult.customers);
    setBalances(inventoryResult.balances);
    setBusinessName(businessResult.businesses.find((item) => item.id === businessId)?.name ?? "");
    const activeStore = storeResult.stores.find((item) => item.id === storeId);
    setStoreName(activeStore?.name ?? "");
    setStoreCode(activeStore?.code ?? "");
    setSelectedProduct((current) => current || activeProducts[0]?.id || "");
  }, [businessId, storeId]);
  useEffect(() => { refresh().catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load products.")); }, [refresh]);
  useEffect(() => {
    const update = () => setIsOnline(window.navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);

  const stockByProduct = useMemo(() => new Map(balances.map((balance) => [balance.productId, balance.quantityMicros])), [balances]);

  const totalMinorBigInt = useMemo(() => cart.reduce((sum, line) => sum + lineTotalMinor(line), BigInt(0)), [cart]);
  const totalIsSafe = totalMinorBigInt <= MAX_SAFE_MINOR;
  const total = totalIsSafe ? Number(totalMinorBigInt) : 0;
  const paymentTotalBigInt = useMemo(() => payments.reduce((sum, payment) => sum + BigInt(payment.amountMinor), BigInt(0)), [payments]);
  const paymentTotalIsSafe = paymentTotalBigInt <= MAX_SAFE_MINOR;
  const paymentDifference = BigInt(total) - paymentTotalBigInt;
  useEffect(() => {
    if (payments.length === 1) setPayments((current) => current.length === 1 ? [{ ...current[0], amountMinor: total, cashReceivedMinor: current[0].method === "cash" ? total : undefined }] : current);
  }, [total, payments.length]);

  async function scanBarcode(event: FormEvent) {
    event.preventDefault(); setError("");
    if (!barcode.trim()) return;
    try {
      const result = await apiRequest<{ product: Product }>(`/products/by-barcode/${encodeURIComponent(barcode.trim())}`, { businessId });
      const product = result.product;
      const currentQuantity = cart.find((line) => line.product.id === product.id)?.quantityMicros ?? 0;
      const availableQuantity = stockByProduct.get(product.id) ?? 0;
      if (currentQuantity + 1_000_000 > availableQuantity) {
        setError(`Insufficient available stock. Remaining: ${Math.max(0, availableQuantity - currentQuantity) / 1_000_000} ${product.baseUnit}.`);
        return;
      }
      setCart((current) => {
        const existing = current.find((line) => line.product.id === product.id);
        if (existing) return current.map((line) => line.product.id === product.id ? { ...line, quantityMicros: line.quantityMicros + 1_000_000 } : line);
        return [...current, { product, quantityMicros: 1_000_000, discountMinor: 0 }];
      });
      setBarcode("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Barcode was not found."); }
  }

  function addLine(event: FormEvent) {
    event.preventDefault(); setError("");
    const product = products.find((item) => item.id === selectedProduct);
    const quantityMicros = Math.round(Number(qty) * 1_000_000);
    if (!product || !Number.isSafeInteger(quantityMicros) || quantityMicros <= 0) { setError("Choose a product and enter a valid quantity."); return; }
    const currentQuantity = cart.find((line) => line.product.id === product.id)?.quantityMicros ?? 0;
    const availableQuantity = stockByProduct.get(product.id) ?? 0;
    if (currentQuantity + quantityMicros > availableQuantity) {
      setError(`Insufficient available stock. Remaining: ${Math.max(0, availableQuantity - currentQuantity) / 1_000_000} ${product.baseUnit}.`);
      return;
    }
    setCart((current) => {
      const existing = current.find((line) => line.product.id === product.id);
      if (existing) return current.map((line) => line.product.id === product.id ? { ...line, quantityMicros: line.quantityMicros + quantityMicros } : line);
      return [...current, { product, quantityMicros, discountMinor: 0 }];
    });
  }

  async function checkout() {
    if (!isOnline) { setError("Connection unavailable. Reconnect and retry the same checkout."); return; }
    setError(""); setReceipt(""); setReceiptData(null); setLoading(true);
    const idempotencyKey = checkoutKey ?? crypto.randomUUID();
    setCheckoutKey(idempotencyKey);
    try {
      const result = await apiRequest<ReceiptData>("/sales", {
        method: "POST", businessId, storeId,
        body: {
          idempotencyKey, customerId: customerId || null,
          items: cart.map((line) => ({ productId: line.product.id, quantityMicros: line.quantityMicros, discountMinor: line.discountMinor })),
          payments: payments.map((payment) => ({ method: payment.method, amountMinor: payment.amountMinor, ...(payment.method === "cash" ? { cashReceivedMinor: payment.cashReceivedMinor ?? payment.amountMinor } : {}), ...(payment.method === "upi" && payment.reference?.trim() ? { reference: payment.reference.trim() } : {}) }))
        }
      });
      setReceipt(`${result.sale.receiptNumber} · ${money(result.sale.totalMinor)}`);
      setReceiptData(result);
      setCheckoutKey(null);
      setCart([]); setCustomerId(""); setPayments([{ method: "cash", amountMinor: 0, cashReceivedMinor: 0 }]);
      try { await refresh(); } catch { setError("Sale recorded, but stock could not be refreshed. Reload before the next checkout."); }
    } catch (reason) { setError((reason instanceof Error ? reason.message : "Checkout failed.") + " Retry this same checkout to safely resolve an uncertain response; the same idempotency key will be reused."); }
    finally { setLoading(false); }
  }

  return <DashboardShell title="Point of sale" description="Create a sale using server-side catalogue prices and tax rules.">
    <div className="pos-layout">
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">NEW TRANSACTION</div><h2>Cart</h2></div><span className="count-chip">{cart.length} lines</span></div>
        <form onSubmit={scanBarcode} className="barcode-form"><label className="field"><span>Scan barcode</span><input autoFocus value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="Scan or type barcode, then press Enter" /></label><button className="secondary-button">Find item</button></form>
        <form onSubmit={addLine} className="inline-form"><label className="field grow"><span>Product</span><select value={selectedProduct} onChange={(e) => setSelectedProduct(e.target.value)}><option value="">Select product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku} · Stock {(stockByProduct.get(p.id) ?? 0) / 1_000_000} {p.baseUnit}</option>)}</select></label><label className="field qty-field"><span>Qty</span><input type="number" min="0.001" step="0.001" value={qty} onChange={(e) => setQty(e.target.value)} /></label><button className="secondary-button add-button">Add</button></form>
        {cart.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Item</th><th>Qty</th><th>Available</th><th>Discount (₹)</th><th>Amount</th><th></th></tr></thead><tbody>{cart.map((line) => <tr key={line.product.id}><td><strong>{line.product.name}</strong><small>{line.product.sku}</small></td><td>{(line.quantityMicros / 1e6).toFixed(3)} {line.product.baseUnit}</td><td>{((stockByProduct.get(line.product.id) ?? 0) / 1_000_000).toFixed(3)} {line.product.baseUnit}</td><td><input aria-label={"Discount for " + line.product.name + " in rupees"} type="number" min="0" step="0.01" max={(Number(lineGrossMinor(line)) / 100).toFixed(2)} value={(line.discountMinor / 100).toFixed(2)} onChange={(e) => { const discountMinor = parseMinorInput(e.target.value); if (discountMinor === null) return; setCart((rows) => rows.map((row) => row.product.id === line.product.id ? { ...row, discountMinor } : row)); }} /></td><td>{moneyBigInt(lineTotalMinor(line))}</td><td><button className="icon-button" onClick={() => setCart((rows) => rows.filter((row) => row.product.id !== line.product.id))}>×</button></td></tr>)}</tbody></table></div> : <div className="empty-state"><h3>Cart is empty</h3><p>Add products to begin checkout.</p></div>}
      </section>
      <aside className="panel checkout-panel"><div className="eyebrow">PAYMENT SUMMARY</div><h2>Checkout</h2><label className="field"><span>Customer (optional)</span><select value={customerId} onChange={(e) => setCustomerId(e.target.value)}><option value="">Walk-in customer</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}{customer.phone ? ` · ${customer.phone}` : ""}</option>)}</select></label><div className="checkout-total"><span>Total due</span><strong>{totalIsSafe ? money(total) : "Amount exceeds supported range"}</strong></div><div className="field"><span>Payment allocations</span>
          {payments.map((payment, index) => <div className="inline-form" key={index}>
            <label className="field grow"><span>Method {index + 1}</span><select value={payment.method} onChange={(e) => setPayments((current) => current.map((row, i) => i === index ? { ...row, method: e.target.value, reference: e.target.value === "upi" ? row.reference : undefined } : row))}><option value="cash">Cash</option><option value="upi">Static QR (UPI)</option><option value="card">Card</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select></label>
            <label className="field qty-field"><span>Amount (₹)</span><input type="number" min="0" step="0.01" value={(payment.amountMinor / 100).toFixed(2)} onChange={(e) => { const amountMinor = parseMinorInput(e.target.value); if (amountMinor === null) return; setPayments((current) => current.map((row, i) => i === index ? { ...row, amountMinor } : row)); }} /></label>
            {payment.method === "upi" && <label className="field grow"><span>UTR / transaction reference (optional)</span><input maxLength={160} value={payment.reference ?? ""} placeholder="Enter UTR after QR payment" onChange={(e) => setPayments((current) => current.map((row, i) => i === index ? { ...row, reference: e.target.value } : row))} /></label>}
            {payments.length > 1 && <button type="button" className="icon-button" aria-label="Remove payment" onClick={() => setPayments((current) => current.filter((_, i) => i !== index))}>×</button>}
          </div>)}
          <button type="button" className="secondary-button" disabled={payments.length >= 5} onClick={() => setPayments((current) => [...current, { method: "upi", amountMinor: 0 }])}>Add payment method</button>
          {payments.some((payment) => payment.method === "cash") && <label className="field"><span>Cash received (₹)</span><input type="number" min="0" step="0.01" value={((payments.find((payment) => payment.method === "cash")?.cashReceivedMinor ?? payments.find((payment) => payment.method === "cash")?.amountMinor ?? 0) / 100).toFixed(2)} onChange={(e) => { const cashReceivedMinor = parseMinorInput(e.target.value); if (cashReceivedMinor === null) return; setPayments((current) => current.map((row) => row.method === "cash" ? { ...row, cashReceivedMinor } : row)); }} /></label>}
          {payments.some((payment) => payment.method === "cash") && <div className="receipt-meta"><span>Change due</span><strong>{money(Math.max(0, (payments.find((payment) => payment.method === "cash")?.cashReceivedMinor ?? payments.find((payment) => payment.method === "cash")?.amountMinor ?? 0) - (payments.find((payment) => payment.method === "cash")?.amountMinor ?? 0)))}</strong></div>}
        </div>
        <div className="checkout-total"><span>{paymentDifference === BigInt(0) ? "Payment allocated" : paymentDifference > BigInt(0) ? "Remaining to allocate" : "Over-allocated"}</span><strong>{moneyBigInt(paymentDifference === BigInt(0) ? paymentTotalBigInt : paymentDifference)}</strong></div>
        {error && <div className="inline-error">{error}</div>}{receipt && <div className="success-notice">Sale recorded: {receipt} <button type="button" className="secondary-button" onClick={() => window.print()}>Print receipt</button></div>}
        <button className="primary-button" disabled={!isOnline || !cart.length || !totalIsSafe || !paymentTotalIsSafe || total <= 0 || loading || paymentDifference !== BigInt(0) || cart.some((line) => line.discountMinor < 0 || BigInt(line.discountMinor) > lineGrossMinor(line)) || payments.some((payment) => !Number.isSafeInteger(payment.amountMinor) || payment.amountMinor <= 0 || (payment.method === "cash" && (!Number.isSafeInteger(payment.cashReceivedMinor ?? payment.amountMinor) || (payment.cashReceivedMinor ?? payment.amountMinor) < payment.amountMinor)))} onClick={checkout}>{loading ? "Processing…" : checkoutKey ? "Retry same checkout" : "Complete sale"}</button>
        {checkoutKey && <button type="button" className="text-button" disabled={loading} onClick={() => { if (window.confirm("Only discard this pending attempt after checking Sales history. If the original request was committed, starting with a new key could create a duplicate sale. Continue?")) setCheckoutKey(null); }}>Discard pending attempt…</button>}
        <p className="helper-text">An open store-day session is required before checkout. Stock shown is the latest server balance and may change at another counter. The API rechecks stock, prices and tax at checkout. Split payment allocations must add up exactly to the sale total. Cash received is recorded separately from the cash amount applied to the bill; change is not counted as store revenue. POS checkout is online-only; if a response is uncertain, retry the same checkout. After a page reload, check Sales history before starting a new sale. <span aria-live="polite">{isOnline ? "Connected" : "Offline — checkout disabled until connection returns."}</span></p>
      </aside>
    </div>
    {receiptData && <div className="print-receipt">
      <header><h1>{businessName || "Store"}</h1><p>{storeName} {storeCode ? `· ${storeCode}` : ""}</p><p>SALES RECEIPT</p></header>
      <div className="receipt-meta"><span>Receipt</span><strong>{receiptData.sale.receiptNumber}</strong></div>
      <div className="receipt-meta"><span>Date</span><span>{new Date(receiptData.sale.createdAt).toLocaleString()}</span></div>
      <hr />
      <table><thead><tr><th>Item</th><th>Qty</th><th>Amount</th></tr></thead><tbody>
        {receiptData.items.map((item, index) => <tr key={index}><td>{item.productNameSnapshot}<small>{item.productSkuSnapshot} · {money(item.unitPriceMinor)} each</small></td><td>{(item.quantityMicros / 1_000_000).toFixed(3)}</td><td>{money(item.lineTotalMinor)}</td></tr>)}
      </tbody></table>
      <hr />
      <div className="receipt-meta"><span>Subtotal</span><span>{money(receiptData.sale.subtotalMinor)}</span></div>
      <div className="receipt-meta"><span>Discount</span><span>{money(receiptData.sale.discountMinor)}</span></div>
      <div className="receipt-meta"><span>Tax</span><span>{money(receiptData.sale.taxMinor)}</span></div>
      <div className="receipt-meta receipt-total"><strong>Total</strong><strong>{money(receiptData.sale.totalMinor)}</strong></div>
      <hr />
      <strong>Payment</strong>
      {receiptData.payments.map((payment, index) => <div className="receipt-meta" key={index}><span>{payment.method === "upi" ? "STATIC QR (UPI)" : payment.method.replace("_", " ").toUpperCase()}</span><span>{money(payment.amountMinor)}</span>{payment.reference && <small>UTR: {payment.reference}</small>}</div>)}
      {receiptData.payments.some((payment) => payment.method === "cash" && payment.cashReceivedMinor !== null) && <><div className="receipt-meta"><span>Cash received</span><span>{money(receiptData.payments.filter((payment) => payment.method === "cash").reduce((sum, payment) => sum + (payment.cashReceivedMinor ?? payment.amountMinor), 0))}</span></div><div className="receipt-meta"><span>Change</span><span>{money(receiptData.payments.filter((payment) => payment.method === "cash").reduce((sum, payment) => sum + (payment.cashReceivedMinor ?? payment.amountMinor) - payment.amountMinor, 0))}</span></div></>}
      <footer>Thank you for shopping with us.</footer>
    </div>}
  </DashboardShell>;
}
