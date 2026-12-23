"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Product = { id: string; sku: string; name: string; baseUnit: string; sellingPriceMinor: number; costPriceMinor: number; taxRateBps: number; barcode: string | null; categoryId: string | null; isActive: boolean };
type Category = { id: string; name: string };
const money = (minor: number) => `₹${(minor / 100).toFixed(2)}`;

export default function ProductsPage() {
  const { businessId, permissions } = useBusinessContext();
  const canWrite = permissions.includes("products.write");
  const [products, setProducts] = useState<Product[]>([]);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [sku, setSku] = useState(""); const [name, setName] = useState(""); const [baseUnit, setBaseUnit] = useState("each");
  const [barcode, setBarcode] = useState(""); const [price, setPrice] = useState("");
  const [cost, setCost] = useState(""); const [tax, setTax] = useState("5");
  const [error, setError] = useState(""); const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!businessId) return;
    const [result, categoryResult] = await Promise.all([
      apiRequest<{ products: Product[] }>("/products", { businessId }),
      apiRequest<{ categories: Category[] }>("/product-categories", { businessId })
    ]);
    setProducts(result.products); setCategories(categoryResult.categories);
  }, [businessId]);

  useEffect(() => { refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Unable to load products.")); }, [refresh]);

  async function createProduct(event: FormEvent) {
    event.preventDefault(); setError(""); setLoading(true);
    try {
      const body = {
        sku, name, baseUnit,
        sellingPriceMinor: Math.round(Number(price) * 100),
        costPriceMinor: Math.round(Number(cost || "0") * 100),
        taxRateBps: Math.round(Number(tax) * 100),
        categoryId: categoryId || null,
        barcode: barcode || null, isActive: true
      };
      if (editingProductId) {
        await apiRequest(`/products/${editingProductId}`, { method: "PATCH", businessId, body });
      } else {
        await apiRequest("/products", { method: "POST", businessId, body });
      }
      setSku(""); setName(""); setBaseUnit("each"); setBarcode(""); setPrice(""); setCost(""); setEditingProductId(null);
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to create product."); }
    finally { setLoading(false); }
  }

  function editProduct(product: Product) {
    setEditingProductId(product.id); setSku(product.sku); setName(product.name); setBaseUnit(product.baseUnit);
    setBarcode(product.barcode || ""); setPrice((product.sellingPriceMinor / 100).toFixed(2));
    setCost((product.costPriceMinor / 100).toFixed(2)); setTax((product.taxRateBps / 100).toString());
    setCategoryId(product.categoryId || "");
  }

  return <DashboardShell title="Products" description="Maintain the business catalogue and selling prices.">
    <div className="module-layout">
      {canWrite && <section className="panel form-panel"><div className="panel-heading"><div><div className="eyebrow">CATALOGUE</div><h2>{editingProductId ? "Edit product" : "Add a product"}</h2></div></div>
        <form onSubmit={createProduct}>
          <label className="field"><span>Product name</span><input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Basmati Rice 1 kg" /></label>
          <div className="form-row"><label className="field"><span>SKU</span><input required value={sku} onChange={(e) => setSku(e.target.value.toUpperCase())} placeholder="RICE-001" /></label><label className="field"><span>Barcode (optional)</span><input value={barcode} onChange={(e) => setBarcode(e.target.value)} /></label></div>
          <label className="field"><span>Base unit</span><select value={baseUnit} onChange={(e) => setBaseUnit(e.target.value)}><option value="each">Each</option><option value="g">Gram (g)</option><option value="kg">Kilogram (kg)</option><option value="ml">Millilitre (ml)</option><option value="l">Litre (l)</option><option value="pack">Pack</option><option value="box">Box</option><option value="metre">Metre</option></select></label>
          <label className="field"><span>Category</span><select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}><option value="">Uncategorized</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
          <div className="category-create"><input value={newCategory} onChange={(e) => setNewCategory(e.target.value)} placeholder="New category name" /><button type="button" className="secondary-button" disabled={!newCategory.trim() || loading} onClick={async () => { setError(""); try { const result = await apiRequest<{ category: Category }>("/product-categories", { method: "POST", businessId, body: { name: newCategory } }); setCategoryId(result.category.id); setNewCategory(""); await refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Unable to create category."); } }}>Add category</button></div>
          <div className="form-row"><label className="field"><span>Selling price (₹)</span><input type="number" min="0" step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} /></label><label className="field"><span>Cost price (₹)</span><input type="number" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} /></label></div>
          <label className="field"><span>Tax rate (%)</span><input type="number" min="0" max="100" step="0.01" value={tax} onChange={(e) => setTax(e.target.value)} /></label>
          {error && <div className="inline-error">{error}</div>}
          <div className="form-row"><button className="primary-button" disabled={loading}>{loading ? "Saving…" : editingProductId ? "Save changes" : "Add product"}</button>{editingProductId && <button type="button" className="secondary-button" onClick={() => { setEditingProductId(null); setSku(""); setName(""); setBaseUnit("each"); setBarcode(""); setPrice(""); setCost(""); }}>Cancel</button>}</div>
        </form>
      </section>}
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">BUSINESS CATALOGUE</div><h2>Products <span className="count-chip">{products.length}</span></h2></div><button className="secondary-button" onClick={() => refresh().catch((e) => setError(e.message))}>Refresh</button></div>
        {products.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Product</th><th>SKU</th><th>Barcode</th><th>Price</th><th>Tax</th>{canWrite && <th></th>}</tr></thead><tbody>{products.map((product) => <tr key={product.id}><td><strong>{product.name}</strong><small>{product.baseUnit}</small></td><td>{product.sku}</td><td>{product.barcode || "—"}</td><td>{money(product.sellingPriceMinor)}</td><td>{(product.taxRateBps / 100).toFixed(2)}%</td>{canWrite && <td><button className="link-button" onClick={() => editProduct(product)}>Edit</button></td>}</tr>)}</tbody></table></div> : <div className="empty-state"><h3>No products yet</h3><p>Add the first catalogue item to begin setting up inventory and checkout.</p></div>}
      </section>
    </div>
  </DashboardShell>;
}
