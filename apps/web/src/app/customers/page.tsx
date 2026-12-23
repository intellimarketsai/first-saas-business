"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Customer = { id: string; name: string; phone: string | null; email: string | null; notes: string | null; createdAt: number };

export default function CustomersPage() {
  const { businessId, permissions } = useBusinessContext();
  const canWrite = permissions.includes("customers.write");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [name, setName] = useState(""); const [phone, setPhone] = useState("");
  const [email, setEmail] = useState(""); const [notes, setNotes] = useState("");
  const [query, setQuery] = useState(""); const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!businessId) return;
    const result = await apiRequest<{ customers: Customer[] }>(`/customers${query ? `?q=${encodeURIComponent(query)}` : ""}`, { businessId });
    setCustomers(result.customers);
  }, [businessId, query]);
  useEffect(() => { refresh().catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load customers.")); }, [refresh]);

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

  return <DashboardShell title="Customers" description="Maintain business-scoped customer records for POS receipts and customer history.">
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
        {customers.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Name</th><th>Phone</th><th>Email</th></tr></thead><tbody>{customers.map((customer) => <tr key={customer.id}><td><strong>{customer.name}</strong><small>{customer.notes || "Customer"}</small></td><td>{customer.phone || "—"}</td><td>{customer.email || "—"}</td></tr>)}</tbody></table></div> : <div className="empty-state"><h3>No customers found</h3><p>Create a customer record or adjust the search query.</p></div>}
      </section>
    </div>
  </DashboardShell>;
}
