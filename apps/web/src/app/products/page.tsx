"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Product = { id: string; sku: string; name: string; baseUnit: string; sellingPriceMinor: number; costPriceMinor: number; taxRateBps: number; barcode: string | null; isActive: boolean };
const money = (minor: number) => `₹${(minor / 100).toFixed(2)}`;

export default function ProductsPage() {
  const { businessId } = useBusinessContext();
  const [products, setProducts] = useState<Product[]>([]);
  const [sku, setSku] = useState(""); const [name, setName] = useState("");
  const [barcode, setBarcode] = useState(""); const [price, setPrice] = useState("");
  const [cost, setCost] = useState(""); const [tax, setTax] = useState("5");
  const [error, setError] = useState(""); const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!businessId) return;
    const result = await apiRequest<{ products: Product[] }>("/products", { businessId });
    setProducts(result.products);
  }, [businessId]);

  useEffect(() => { refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Unable to load products.")); }, [refresh]);

  async function createProduct(event: FormEvent) {
    event.preventDefault(); setError(""); setLoading(true);
    try {
      await apiRequest("/products", {
        method: "POST", businessId,
        body: {
          sku, name, baseUnit: "each",
          sellingPriceMinor: Math.round(Number(price) * 100),
          costPriceMinor: Math.round(Number(cost || "0") * 100),
          taxRateBps: Math.round(Number(tax) * 100),
          barcode: barcode || null
        }
      });
      setSku(""); setName(""); setBarcode(""); setPrice(""); setCost("");
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to create product."); }
    finally { setLoading(false); }
  }

  return <DashboardShell title="Products" description="Maintain the business catalogue and selling prices.">
    <div className="module-layout">
      <section className="panel form-panel"><div className="panel-heading"><div><div className="eyebrow">CATALOGUE</div><h2>Add a product</h2></div></div>
        <form onSubmit={createProduct}>
          <label className="field"><span>Product name</span><input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Basmati Rice 1 kg" /></label>
          <div className="form-row"><label className="field"><span>SKU</span><input required value={sku} onChange={(e) => setSku(e.target.value.toUpperCase())} placeholder="RICE-001" /></label><label className="field"><span>Barcode (optional)</span><input value={barcode} onChange={(e) => setBarcode(e.target.value)} /></label></div>
          <div className="form-row"><label className="field"><span>Selling price (₹)</span><input type="number" min="0" step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} /></label><label className="field"><span>Cost price (₹)</span><input type="number" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} /></label></div>
          <label className="field"><span>Tax rate (%)</span><input type="number" min="0" max="100" step="0.01" value={tax} onChange={(e) => setTax(e.target.value)} /></label>
          {error && <div className="inline-error">{error}</div>}
          <button className="primary-button" disabled={loading}>{loading ? "Saving…" : "Add product"}</button>
        </form>
      </section>
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">BUSINESS CATALOGUE</div><h2>Products <span className="count-chip">{products.length}</span></h2></div><button className="secondary-button" onClick={() => refresh().catch((e) => setError(e.message))}>Refresh</button></div>
        {products.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Product</th><th>SKU</th><th>Barcode</th><th>Price</th><th>Tax</th></tr></thead><tbody>{products.map((product) => <tr key={product.id}><td><strong>{product.name}</strong><small>{product.baseUnit}</small></td><td>{product.sku}</td><td>{product.barcode || "—"}</td><td>{money(product.sellingPriceMinor)}</td><td>{(product.taxRateBps / 100).toFixed(2)}%</td></tr>)}</tbody></table></div> : <div className="empty-state"><h3>No products yet</h3><p>Add the first catalogue item to begin setting up inventory and checkout.</p></div>}
      </section>
    </div>
  </DashboardShell>;
}
