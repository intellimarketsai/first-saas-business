"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Customer = {
  id: string; name: string; phone: string | null; email: string | null; notes: string | null;
  isActive: boolean; createdAt: number; orderCount?: number; lifetimeSpendMinor?: number;
};
type CustomerProfile = {
  customer: Customer;
  sales: Array<{ id: string; receiptNumber: string; totalMinor: number; createdAt: number }>;
  returns: Array<{ id: string; returnNumber: string; refundTotalMinor: number; createdAt: number }>;
  metrics: { orderCount: number; grossSpendMinor: number; refundedMinor: number; netSpendMinor: number; averageOrderMinor: number; lastPurchaseAt: number | null };
};
const money = (minor: number) => `₹${(minor / 100).toFixed(2)}`;

export default function CustomersPage() {
  const { businessId, permissions } = useBusinessContext();
  const canWrite = permissions.includes("customers.write");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selected, setSelected] = useState<CustomerProfile | null>(null);
  const [name, setName] = useState(""); const [phone, setPhone] = useState("");
  const [email, setEmail] = useState(""); const [notes, setNotes] = useState("");
  const [query, setQuery] = useState(""); const [error, setError] = useState("");
  const [loading, setLoading] = useState(false); const [includeInactive, setIncludeInactive] = useState(false);
  const [editing, setEditing] = useState(false);

  const refresh = useCallback(async () => {
    if (!businessId) return;
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (includeInactive) params.set("includeInactive", "true");
    const queryString = params.toString();
    const result = await apiRequest<{ customers: Customer[] }>(`/customers${queryString ? `?${queryString}` : ""}`, { businessId });
    setCustomers(result.customers);
  }, [businessId, query, includeInactive]);
  useEffect(() => { refresh().catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load customers.")); }, [refresh]);

  async function openCustomer(id: string) {
    setError("");
    try {
      const profile = await apiRequest<CustomerProfile>(`/customers/${id}`, { businessId });
      setSelected(profile); setEditing(false);
      setName(profile.customer.name); setPhone(profile.customer.phone || "");
      setEmail(profile.customer.email || ""); setNotes(profile.customer.notes || "");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load customer profile."); }
  }

  async function create(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError("");
    try {
      await apiRequest("/customers", {
        method: "POST", businessId,
        body: { name, phone: phone || null, email: email || null, notes: notes || null, idempotencyKey: crypto.randomUUID() }
      });
      setName(""); setPhone(""); setEmail(""); setNotes(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to create customer."); }
    finally { setLoading(false); }
  }

  async function saveCustomer(event: FormEvent) {
    event.preventDefault(); if (!selected) return;
    setLoading(true); setError("");
    try {
      await apiRequest(`/customers/${selected.customer.id}`, {
        method: "PATCH", businessId,
        body: { name, phone: phone || null, email: email || null, notes: notes || null }
      });
      await refresh(); await openCustomer(selected.customer.id);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to update customer."); }
    finally { setLoading(false); }
  }

  async function changeStatus() {
    if (!selected) return;
    const isActive = !selected.customer.isActive;
    if (!isActive && !window.confirm("Archive this customer? Existing sales and receipts will be preserved.")) return;
    setLoading(true); setError("");
    try {
      await apiRequest(`/customers/${selected.customer.id}`, { method: "PATCH", businessId, body: { isActive } });
      await refresh(); await openCustomer(selected.customer.id);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to change customer status."); }
    finally { setLoading(false); }
  }

  return <DashboardShell title="Customers" description="Customer directory, purchase history and lifetime-value overview.">
    {error && <div className="inline-error">{error}</div>}
    <div className="module-layout">
      {canWrite && <section className="panel form-panel"><div className="eyebrow">CUSTOMER CRM</div><h2>Add customer</h2><form onSubmit={create}>
        <label className="field"><span>Customer name</span><input required maxLength={180} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field"><span>Phone</span><input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} /></label>
        <label className="field"><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} /></label>
        <label className="field"><span>Notes</span><textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} rows={3} /></label>
        <button className="primary-button" disabled={loading}>{loading ? "Saving…" : "Add customer"}</button>
      </form></section>}
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">CUSTOMER DIRECTORY</div><h2>Customers <span className="count-chip">{customers.length}</span></h2></div></div>
        <input className="search-input" placeholder="Search name, phone or email" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="check-field"><input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} /> Include archived customers</label>
        {customers.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Customer</th><th>Orders</th><th>Lifetime spend</th><th>Status</th><th></th></tr></thead><tbody>{customers.map((customer) => <tr key={customer.id}><td><strong>{customer.name}</strong><small>{customer.phone || customer.email || "No contact details"}</small></td><td>{customer.orderCount ?? 0}</td><td>{money(customer.lifetimeSpendMinor ?? 0)}</td><td>{customer.isActive ? "Active" : "Archived"}</td><td><button className="link-button" onClick={() => openCustomer(customer.id)}>View</button></td></tr>)}</tbody></table></div> : <div className="empty-state"><h3>No customers found</h3><p>Create a customer record or adjust the search query.</p></div>}
      </section>
    </div>

    {selected && <section className="panel customer-profile">
      <div className="panel-heading"><div><div className="eyebrow">CUSTOMER PROFILE</div><h2>{selected.customer.name}</h2><p>{selected.customer.isActive ? "Active customer" : "Archived customer"} · Added {new Date(selected.customer.createdAt).toLocaleDateString()}</p></div>
        <div className="action-row">{canWrite && <><button className="secondary-button" onClick={() => setEditing((value) => !value)}>{editing ? "Cancel edit" : "Edit profile"}</button><button className="secondary-button" disabled={loading} onClick={changeStatus}>{selected.customer.isActive ? "Archive" : "Reactivate"}</button></>}</div>
      </div>
      {editing && canWrite ? <form onSubmit={saveCustomer} className="customer-edit-grid">
        <label className="field"><span>Name</span><input required maxLength={180} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field"><span>Phone</span><input maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        <label className="field"><span>Email</span><input type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="field"><span>Notes</span><textarea maxLength={1000} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <button className="primary-button" disabled={loading}>{loading ? "Saving…" : "Save changes"}</button>
      </form> : <p>{selected.customer.phone || "No phone"} · {selected.customer.email || "No email"} · {selected.customer.notes || "No notes"}</p>}
      <div className="stats-grid">
        <div className="stat-card"><span>Orders</span><strong>{selected.metrics.orderCount}</strong></div>
        <div className="stat-card"><span>Net lifetime spend</span><strong>{money(selected.metrics.netSpendMinor)}</strong></div>
        <div className="stat-card"><span>Average order</span><strong>{money(selected.metrics.averageOrderMinor)}</strong></div>
        <div className="stat-card"><span>Last purchase</span><strong>{selected.metrics.lastPurchaseAt ? new Date(selected.metrics.lastPurchaseAt).toLocaleDateString() : "—"}</strong></div>
      </div>
      <div className="panel-heading"><h3>Purchase history</h3><span className="count-chip">{selected.sales.length}</span></div>
      {selected.sales.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Receipt</th><th>Date</th><th>Amount</th></tr></thead><tbody>{selected.sales.map((sale) => <tr key={sale.id}><td>{sale.receiptNumber}</td><td>{new Date(sale.createdAt).toLocaleString()}</td><td>{money(sale.totalMinor)}</td></tr>)}</tbody></table></div> : <div className="empty-state"><p>No linked purchases yet.</p></div>}
      {selected.returns.length > 0 && <><div className="panel-heading"><h3>Returns & refunds</h3></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Return</th><th>Date</th><th>Refund</th></tr></thead><tbody>{selected.returns.map((row) => <tr key={row.id}><td>{row.returnNumber}</td><td>{new Date(row.createdAt).toLocaleString()}</td><td>{money(row.refundTotalMinor)}</td></tr>)}</tbody></table></div></>}
    </section>}
  </DashboardShell>;
}
