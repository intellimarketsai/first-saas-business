"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Product = { id: string; name: string; sku: string; baseUnit: string };
type Balance = { productId: string; quantityMicros: number; updatedAt: number };
type Movement = { id: string; productId: string; movementType: string; quantityDeltaMicros: number; unitCostMinor: number | null; createdAt: number };
type Store = { id: string; name: string; code: string };
type CountItem = { productId: string; skuSnapshot: string; productNameSnapshot: string; expectedQuantityMicros: number; countedQuantityMicros: number | null; varianceMicros: number | null };
type InventoryCount = { id: string; countNumber: string; status: string; note: string | null; startedAt: number };
type LowStockProduct = { productId: string; sku: string; name: string; baseUnit: string; quantityMicros: number; reorderPointMicros: number; reorderQuantityMicros: number };
const quantity = (micros: number) => (micros / 1_000_000).toLocaleString("en-IN", { maximumFractionDigits: 3 });

export default function InventoryPage() {
  const { businessId, storeId, permissions } = useBusinessContext();
  const canAdjust = permissions.includes("inventory.write");
  const [products, setProducts] = useState<Product[]>([]);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [lowStock, setLowStock] = useState<LowStockProduct[]>([]);\n  const [counts, setCounts] = useState<InventoryCount[]>([]);\n  const [activeCount, setActiveCount] = useState<{ count: InventoryCount; items: CountItem[] } | null>(null);\n  const [countNote, setCountNote] = useState("");\n  const [countInputs, setCountInputs] = useState<Record<string, string>>({});\n  const [countBusy, setCountBusy] = useState(false);
  const [reorderProductId, setReorderProductId] = useState("");
  const [reorderPoint, setReorderPoint] = useState("");
  const [reorderQuantity, setReorderQuantity] = useState("");
  const [savingReorder, setSavingReorder] = useState(false);
  const [transferProductId, setTransferProductId] = useState("");
  const [destinationStoreId, setDestinationStoreId] = useState("");
  const [transferQty, setTransferQty] = useState("");
  const [transferNote, setTransferNote] = useState("");
  const [transferring, setTransferring] = useState(false);
  const [productId, setProductId] = useState("");
  const [movementType, setMovementType] = useState("adjustment");
  const [direction, setDirection] = useState("increase");
  const [qty, setQty] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    if (!businessId || !storeId) return;
    const [productResult, balanceResult, movementResult, storeResult, lowStockResult, countResult] = await Promise.all([
      apiRequest<{ products: Product[] }>("/products", { businessId }),
      apiRequest<{ balances: Balance[] }>("/inventory/balances", { businessId, storeId }),
      apiRequest<{ movements: Movement[] }>("/inventory/movements", { businessId, storeId }),
      apiRequest<{ stores: Store[] }>(`/businesses/${businessId}/stores`, { businessId }),
      apiRequest<{ products: LowStockProduct[] }>("/inventory/low-stock", { businessId, storeId }),\n      apiRequest<{ counts: InventoryCount[] }>("/inventory/counts", { businessId, storeId })
    ]);
    setProducts(productResult.products); setBalances(balanceResult.balances); setMovements(movementResult.movements); setStores(storeResult.stores.filter((store) => store.id !== storeId)); setLowStock(lowStockResult.products); setCounts(countResult.counts);
    if (!productId && productResult.products[0]) setProductId(productResult.products[0].id);
  }, [businessId, storeId, productId]);

  useEffect(() => { refresh().catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load inventory.")); }, [refresh]);
  const names = new Map(products.map((product) => [product.id, product.name]));


  async function beginCount() {
    setCountBusy(true); setError("");
    try {
      const result = await apiRequest<{ count: InventoryCount; items: CountItem[] }>("/inventory/counts", { method: "POST", businessId, storeId, body: { note: countNote || null } });
      setActiveCount(result); setCountInputs({}); setCountNote(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to start stock count."); }
    finally { setCountBusy(false); }
  }
  async function saveCountItem(productId: string) {
    if (!activeCount) return;
    const raw = countInputs[productId];
    if (raw === undefined || raw.trim() === "") return;
    const countedQuantityMicros = Math.round(Number(raw) * 1_000_000);
    setCountBusy(true); setError("");
    try {
      await apiRequest("/inventory/counts/" + activeCount.count.id + "/items/" + productId, { method: "PUT", businessId, storeId, body: { countedQuantityMicros } });
      const detail = await apiRequest<{ count: InventoryCount; items: CountItem[] }>("/inventory/counts/" + activeCount.count.id, { businessId, storeId });
      setActiveCount(detail);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to save counted quantity."); }
    finally { setCountBusy(false); }
  }
  async function finishCount() {
    if (!activeCount) return;
    setCountBusy(true); setError("");
    try {
      await apiRequest("/inventory/counts/" + activeCount.count.id + "/complete", { method: "POST", businessId, storeId });
      setActiveCount(null); setCountInputs({}); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to complete stock count."); }
    finally { setCountBusy(false); }
  }
\n  async function saveReorderLevel(event: FormEvent) {
    event.preventDefault(); setError(""); setSavingReorder(true);
    try {
      await apiRequest("/inventory/reorder-levels", { method: "PUT", businessId, storeId, body: { productId: reorderProductId, reorderPointMicros: Math.round(Number(reorderPoint) * 1_000_000), reorderQuantityMicros: Math.round(Number(reorderQuantity || "0") * 1_000_000) } });
      setReorderPoint(""); setReorderQuantity(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to save reorder level."); }
    finally { setSavingReorder(false); }
  }

  async function recordTransfer(event: FormEvent) {
    event.preventDefault(); setError(""); setTransferring(true);
    try {
      await apiRequest("/inventory/transfers", { method: "POST", businessId, storeId, body: { productId: transferProductId, destinationStoreId, quantityMicros: Math.round(Number(transferQty) * 1_000_000), idempotencyKey: crypto.randomUUID(), note: transferNote || null } });
      setTransferQty(""); setTransferNote(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to transfer stock."); }
    finally { setTransferring(false); }
  }

  async function recordMovement(event: FormEvent) {
    event.preventDefault(); setError(""); setSaving(true);
    const quantityMicros = Math.round(Number(qty) * 1_000_000);
    const sign = movementType === "damage" || (movementType === "adjustment" && direction === "decrease") ? -1 : 1;
    try {
      await apiRequest("/inventory/movements", {
        method: "POST", businessId, storeId,
        body: {
          productId, movementType, quantityDeltaMicros: quantityMicros * sign,
          unitCostMinor: Math.round(Number(unitCost || "0") * 100),
          idempotencyKey: crypto.randomUUID(), note: note || null
        }
      });
      setQty(""); setUnitCost(""); setNote(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to record stock movement."); }
    finally { setSaving(false); }
  }

  return <DashboardShell title="Inventory" description="Store-wise stock balances and immutable movement history.">
    {error && <div className="inline-error">{error}</div>}
    <div className="module-layout inventory-layout">
      {canAdjust && <section className="panel form-panel"><div className="eyebrow">STOCK CONTROL</div><h2>Record stock movement</h2><form onSubmit={recordMovement}>
        <label className="field"><span>Product</span><select required value={productId} onChange={(e) => setProductId(e.target.value)}><option value="">Select product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label>
        <label className="field"><span>Movement type</span><select value={movementType} onChange={(e) => setMovementType(e.target.value)}><option value="opening">Opening stock</option><option value="adjustment">Stock adjustment</option><option value="damage">Damage / expiry</option></select></label>
        {movementType === "adjustment" && <label className="field"><span>Adjustment direction</span><select value={direction} onChange={(e) => setDirection(e.target.value)}><option value="increase">Increase stock</option><option value="decrease">Decrease stock</option></select></label>}
        <label className="field"><span>Quantity</span><input type="number" min="0.001" step="0.001" required value={qty} onChange={(e) => setQty(e.target.value)} /></label>
        <label className="field"><span>Unit cost (₹, optional)</span><input type="number" min="0" step="0.01" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} /></label>
        <label className="field"><span>Reason / note</span><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></label>
        <button className="primary-button" disabled={saving || !products.length}>{saving ? "Recording…" : "Record movement"}</button>
      </form></section>}
      <div className="inventory-data">
    {canAdjust && stores.length > 0 && <section className="panel form-panel"><div className="eyebrow">MULTI-STORE OPERATIONS</div><h2>Transfer stock to another store</h2><form onSubmit={recordTransfer}>
      <label className="field"><span>Product</span><select required value={transferProductId} onChange={(e) => setTransferProductId(e.target.value)}><option value="">Select product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label>
      <label className="field"><span>Destination store</span><select required value={destinationStoreId} onChange={(e) => setDestinationStoreId(e.target.value)}><option value="">Select destination</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name} · {store.code}</option>)}</select></label>
      <label className="field"><span>Quantity</span><input type="number" min="0.001" step="0.001" required value={transferQty} onChange={(e) => setTransferQty(e.target.value)} /></label>
      <label className="field"><span>Transfer note</span><input value={transferNote} onChange={(e) => setTransferNote(e.target.value)} maxLength={1000} /></label>
      <button className="primary-button" disabled={transferring || !transferProductId || !destinationStoreId}>{transferring ? "Transferring…" : "Transfer stock"}</button>
      <p className="muted">Both store balances and paired stock-ledger entries update in one transaction. Transfers cannot create negative source stock.</p>
    </form></section>}
    
    <div className="metric-grid"><div className="metric-card"><span>Low-stock alerts</span><strong>{lowStock.length}</strong></div><div className="metric-card"><span>Tracked products</span><strong>{balances.length}</strong></div><div className="metric-card"><span>Stock movement records</span><strong>{movements.length}</strong></div><div className="metric-card"><span>Store</span><strong className="metric-text">{storeId ? "Selected" : "—"}</strong></div></div>

    {canAdjust && <section className="panel">
      <div className="eyebrow">PHYSICAL STOCKTAKE</div><h2>Cycle count & reconciliation</h2>
      {!activeCount ? <><label className="field"><span>Count note</span><input value={countNote} onChange={(e) => setCountNote(e.target.value)} maxLength={1000} placeholder="e.g. Month-end count" /></label><button className="primary-button" disabled={countBusy} onClick={beginCount}>{countBusy ? "Starting…" : "Start physical count"}</button>
      {counts.length > 0 && <div className="table-wrap"><table className="data-table"><thead><tr><th>Count</th><th>Status</th><th>Started</th></tr></thead><tbody>{counts.map((count) => <tr key={count.id}><td><button className="secondary-button" onClick={async () => { const detail = await apiRequest<{count: InventoryCount; items: CountItem[] }>("/inventory/counts/" + count.id, { businessId, storeId }); setActiveCount(detail); }}>{count.countNumber}</button></td><td>{count.status}</td><td>{new Date(count.startedAt).toLocaleString()}</td></tr>)}</tbody></table></div>}</>
      : <><p className="muted">{activeCount.count.countNumber} · {activeCount.count.note || "Physical count"} · Draft snapshot</p><div className="table-wrap"><table className="data-table"><thead><tr><th>Product</th><th>System quantity</th><th>Physical count</th><th>Variance</th></tr></thead><tbody>{activeCount.items.map((item) => <tr key={item.productId}><td><strong>{item.productNameSnapshot}</strong><div>{item.skuSnapshot}</div></td><td>{quantity(item.expectedQuantityMicros)}</td><td><input aria-label={"Count " + item.productNameSnapshot} type="number" min="0" step="0.001" value={countInputs[item.productId] ?? (item.countedQuantityMicros === null ? "" : String(item.countedQuantityMicros / 1_000_000))} onChange={(e) => setCountInputs(v => ({...v, [item.productId]: e.target.value}))} onBlur={() => saveCountItem(item.productId)} /></td><td>{item.varianceMicros === null ? "Pending" : quantity(item.varianceMicros)}</td></tr>)}</tbody></table></div><p className="muted">Enter each physical quantity and move out of the field to save. Completion is blocked if any item is missing or stock changed after the snapshot.</p><button className="primary-button" disabled={countBusy || activeCount.items.some(item => item.countedQuantityMicros === null)} onClick={finishCount}>{countBusy ? "Completing…" : "Complete count & post variances"}</button><button className="secondary-button" onClick={() => setActiveCount(null)}>Close count view</button></>}
    </section>}
\n    {canAdjust && <section className="panel"><div className="eyebrow">REPLENISHMENT CONTROL</div><h2>Set low-stock threshold</h2><form onSubmit={saveReorderLevel}>
      <label className="field"><span>Product</span><select required value={reorderProductId} onChange={(e) => setReorderProductId(e.target.value)}><option value="">Select product</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label>
      <label className="field"><span>Alert when stock is at or below</span><input type="number" min="0" step="0.001" required value={reorderPoint} onChange={(e) => setReorderPoint(e.target.value)} /></label>
      <label className="field"><span>Suggested reorder quantity</span><input type="number" min="0" step="0.001" value={reorderQuantity} onChange={(e) => setReorderQuantity(e.target.value)} /></label>
      <button className="primary-button" disabled={savingReorder || !reorderProductId}>{savingReorder ? "Saving…" : "Save reorder rule"}</button>
    </form></section>}
    <section className="panel"><div className="panel-heading"><div><div className="eyebrow">LOW-STOCK ALERTS</div><h2>Replenishment required</h2></div></div>
      {lowStock.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Product</th><th>On hand</th><th>Alert threshold</th><th>Suggested order</th></tr></thead><tbody>{lowStock.map((item) => <tr key={item.productId}><td><strong>{item.name}</strong><div>{item.sku}</div></td><td className="negative-value">{quantity(item.quantityMicros)} {item.baseUnit}</td><td>{quantity(item.reorderPointMicros)} {item.baseUnit}</td><td>{quantity(item.reorderQuantityMicros)} {item.baseUnit}</td></tr>)}</tbody></table></div> : <div className="empty-state"><p>No products are below their configured reorder thresholds.</p></div>}
    </section>
    <section className="panel"><div className="panel-heading"><div><div className="eyebrow">CURRENT STOCK</div><h2>Stock balances</h2></div><button className="secondary-button" onClick={() => refresh().catch((e) => setError(e.message))}>Refresh</button></div>
      {balances.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Product</th><th>SKU</th><th>On hand</th><th>Last updated</th></tr></thead><tbody>{balances.map((balance) => { const product = products.find((p) => p.id === balance.productId); return <tr key={balance.productId}><td><strong>{names.get(balance.productId) || balance.productId}</strong></td><td>{product?.sku || "—"}</td><td>{quantity(balance.quantityMicros)} {product?.baseUnit || ""}</td><td>{new Date(balance.updatedAt).toLocaleString()}</td></tr>; })}</tbody></table></div> : <div className="empty-state"><h3>No stock balances</h3><p>Receive stock from a supplier or record an opening stock movement.</p></div>}
    </section>
    <section className="panel section-gap"><div className="panel-heading"><div><div className="eyebrow">AUDIT TRAIL</div><h2>Recent stock movements</h2></div></div>
      {movements.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Product</th><th>Movement</th><th>Quantity delta</th><th>Recorded</th></tr></thead><tbody>{movements.map((movement) => <tr key={movement.id}><td>{names.get(movement.productId) || movement.productId}</td><td><span className="tag">{movement.movementType}</span></td><td className={movement.quantityDeltaMicros < 0 ? "negative-value" : "positive-value"}>{movement.quantityDeltaMicros > 0 ? "+" : ""}{quantity(movement.quantityDeltaMicros)} {products.find((p) => p.id === movement.productId)?.baseUnit || ""}</td><td>{new Date(movement.createdAt).toLocaleString()}</td></tr>)}</tbody></table></div> : <div className="empty-state"><p>No stock movements recorded yet.</p></div>}
    </section>
      </div>
    </div>
  </DashboardShell>;
}
