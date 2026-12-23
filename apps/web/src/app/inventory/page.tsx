"use client";

import { useCallback, useEffect, useState } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Product = { id: string; name: string; sku: string };
type Balance = { productId: string; quantityMicros: number; updatedAt: number };
type Movement = { id: string; productId: string; movementType: string; quantityDeltaMicros: number; unitCostMinor: number | null; createdAt: number };
const quantity = (micros: number) => (micros / 1_000_000).toLocaleString("en-IN", { maximumFractionDigits: 3 });

export default function InventoryPage() {
  const { businessId, storeId } = useBusinessContext();
  const [products, setProducts] = useState<Product[]>([]);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (!businessId || !storeId) return;
    const [productResult, balanceResult, movementResult] = await Promise.all([
      apiRequest<{ products: Product[] }>("/products", { businessId }),
      apiRequest<{ balances: Balance[] }>("/inventory/balances", { businessId, storeId }),
      apiRequest<{ movements: Movement[] }>("/inventory/movements", { businessId, storeId })
    ]);
    setProducts(productResult.products); setBalances(balanceResult.balances); setMovements(movementResult.movements);
  }, [businessId, storeId]);

  useEffect(() => { refresh().catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load inventory.")); }, [refresh]);
  const names = new Map(products.map((product) => [product.id, product.name]));

  return <DashboardShell title="Inventory" description="Store-wise stock balances and immutable movement history.">
    {error && <div className="inline-error">{error}</div>}
    <div className="metric-grid"><div className="metric-card"><span>Tracked products</span><strong>{balances.length}</strong></div><div className="metric-card"><span>Stock movement records</span><strong>{movements.length}</strong></div><div className="metric-card"><span>Store</span><strong className="metric-text">{storeId ? "Selected" : "—"}</strong></div></div>
    <section className="panel"><div className="panel-heading"><div><div className="eyebrow">CURRENT STOCK</div><h2>Stock balances</h2></div><button className="secondary-button" onClick={() => refresh().catch((e) => setError(e.message))}>Refresh</button></div>
      {balances.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Product</th><th>SKU</th><th>On hand</th><th>Last updated</th></tr></thead><tbody>{balances.map((balance) => { const product = products.find((p) => p.id === balance.productId); return <tr key={balance.productId}><td><strong>{names.get(balance.productId) || balance.productId}</strong></td><td>{product?.sku || "—"}</td><td>{quantity(balance.quantityMicros)}</td><td>{new Date(balance.updatedAt).toLocaleString()}</td></tr>; })}</tbody></table></div> : <div className="empty-state"><h3>No stock balances</h3><p>Receive stock from a supplier or record an opening stock movement.</p></div>}
    </section>
    <section className="panel section-gap"><div className="panel-heading"><div><div className="eyebrow">AUDIT TRAIL</div><h2>Recent stock movements</h2></div></div>
      {movements.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Product</th><th>Movement</th><th>Quantity delta</th><th>Recorded</th></tr></thead><tbody>{movements.map((movement) => <tr key={movement.id}><td>{names.get(movement.productId) || movement.productId}</td><td><span className="tag">{movement.movementType}</span></td><td className={movement.quantityDeltaMicros < 0 ? "negative-value" : "positive-value"}>{movement.quantityDeltaMicros > 0 ? "+" : ""}{quantity(movement.quantityDeltaMicros)}</td><td>{new Date(movement.createdAt).toLocaleString()}</td></tr>)}</tbody></table></div> : <div className="empty-state"><p>No stock movements recorded yet.</p></div>}
    </section>
  </DashboardShell>;
}
