"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Expense = { id: string; expenseNumber: string; category: string; description: string; amountMinor: number; paymentMethod: string; reference: string | null; incurredAt: number };
const money = (minor: number) => `₹${(minor / 100).toFixed(2)}`;

export default function ExpensesPage() {
  const { businessId, storeId, permissions } = useBusinessContext();
  const canManage = permissions.includes("finance.manage");
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [category, setCategory] = useState("Utilities");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!businessId || !storeId || !canManage) return;
    const result = await apiRequest<{ expenses: Expense[] }>("/expenses", { businessId, storeId });
    setExpenses(result.expenses);
  }, [businessId, storeId, canManage]);
  useEffect(() => { refresh().catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load expenses.")); }, [refresh]);

  async function submit(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError(""); setMessage("");
    try {
      await apiRequest("/expenses", {
        method: "POST", businessId, storeId,
        body: {
          category, description, amountMinor: Math.round(Number(amount) * 100),
          paymentMethod, reference: reference || null, idempotencyKey: crypto.randomUUID()
        }
      });
      setDescription(""); setAmount(""); setReference("");
      setMessage("Expense recorded."); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to record expense."); }
    finally { setLoading(false); }
  }

  const total = expenses.reduce((sum, expense) => sum + expense.amountMinor, 0);

  return <DashboardShell title="Expenses" description="Record store expenses and reconcile cash payouts with the drawer.">
    {!canManage ? <div className="panel"><p className="helper-text">Your role does not have finance/expense management access.</p></div> : <>
    {error && <div className="inline-error">{error}</div>}{message && <div className="success-notice">{message}</div>}
    <div className="module-layout">
      <section className="panel form-panel"><div className="eyebrow">NEW EXPENSE</div><h2>Record an expense</h2>
        <form onSubmit={submit}>
          <label className="field"><span>Category</span><select value={category} onChange={(e) => setCategory(e.target.value)}><option>Utilities</option><option>Rent</option><option>Repairs & maintenance</option><option>Transport</option><option>Staff welfare</option><option>Office supplies</option><option>Other</option></select></label>
          <label className="field"><span>Description</span><input required maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What was this expense for?" /></label>
          <label className="field"><span>Amount (₹)</span><input type="number" min="0.01" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className="field"><span>Payment method</span><select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select></label>
          <label className="field"><span>Reference (optional)</span><input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={160} /></label>
          {paymentMethod === "cash" && <p className="helper-text">Cash expenses reduce the open drawer balance. An open store day and sufficient recorded cash are required.</p>}
          <button className="primary-button" disabled={loading}>{loading ? "Saving…" : "Record expense"}</button>
        </form>
      </section>
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">STORE EXPENSE LEDGER</div><h2>Recent expenses</h2></div><span className="count-chip">{expenses.length}</span></div>
        <div className="metric-card expense-total"><span>Recorded expense total · current list</span><strong>{money(total)}</strong></div>
        {expenses.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Expense</th><th>Category</th><th>Amount</th><th>Method</th><th>Date</th></tr></thead><tbody>{expenses.map((expense) => <tr key={expense.id}><td><strong>{expense.expenseNumber}</strong><small>{expense.description}</small></td><td>{expense.category}</td><td>{money(expense.amountMinor)}</td><td><span className="tag">{expense.paymentMethod}</span></td><td>{new Date(expense.incurredAt).toLocaleString()}</td></tr>)}</tbody></table></div> : <div className="empty-state"><h3>No expenses recorded</h3><p>Store expenses will appear here as immutable records.</p></div>}
      </section>
    </div>
    </>}
  </DashboardShell>;
}
