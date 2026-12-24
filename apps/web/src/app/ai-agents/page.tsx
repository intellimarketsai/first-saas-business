"use client";

import { useState } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Finding = { id: string; agent: string; severity: "critical" | "warning" | "info"; title: string; explanation: string; evidence: Record<string, string | number>; recommendedAction: string; actionMode: string };
type Result = { mode: string; generatedAt: string; period: { from: string; to: string; stores: Array<{ id: string; name: string }> }; summary: { critical: number; warning: number; info: number }; findings: Finding[]; safety: { actionsExecuted: number; approvalRequired: boolean; note: string } };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
const prior = () => { const d = new Date(); d.setDate(d.getDate()-29); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };

export default function AIAgentsPage() {
  const { businessId, storeId, permissions } = useBusinessContext();
  const [from, setFrom] = useState(prior);
  const [to, setTo] = useState(today);
  const [scope, setScope] = useState<"current_store" | "accessible_stores">("accessible_stores");
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const canRead = permissions.includes("reports.read");
  async function run() {
    if (!businessId || !storeId) return;
    setLoading(true); setError("");
    try {
      const response = await apiRequest<{ run: Result }>("/ai/agents/run", { method: "POST", businessId, storeId, body: { from, to, scope } });
      setResult(response.run);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to run business agents."); }
    finally { setLoading(false); }
  }
  return <DashboardShell title="AI intelligence & agents" description="Operational signals, explainable findings and guarded recommendations.">
    {!canRead ? <div className="panel"><p className="helper-text">Your role does not have reporting access required by the business agents.</p></div> : <>
      <section className="panel bi-toolbar">
        <label className="field"><span>From</span><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field"><span>To</span><input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="field"><span>Scope</span><select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}><option value="accessible_stores">All accessible stores</option><option value="current_store">Selected store</option></select></label>
        <button className="primary-button" onClick={run} disabled={loading || !businessId || !storeId}>{loading ? "Agents analysing…" : "Run AI agents"}</button>
      </section>
      {error && <div className="inline-error">{error}</div>}
      {result && <>
        <div className="metric-grid report-metrics">
          <div className="metric-card"><span>Critical</span><strong>{result.summary.critical}</strong><small>Requires prompt review</small></div>
          <div className="metric-card"><span>Warnings</span><strong>{result.summary.warning}</strong><small>Operational attention</small></div>
          <div className="metric-card"><span>Information</span><strong>{result.summary.info}</strong><small>Monitoring signals</small></div>
          <div className="metric-card"><span>Actions executed</span><strong>{result.safety.actionsExecuted}</strong><small>Agents are read-only</small></div>
        </div>
        <div className="bi-period-line"><span>{result.period.from} → {result.period.to}</span><span>{result.period.stores.length} stores · Generated {new Date(result.generatedAt).toLocaleString()}</span></div>
        <div className="ai-finding-list">{result.findings.map((finding) => <article className="panel ai-finding" key={finding.id}>
          <div className="panel-heading"><div><div className="eyebrow">{finding.agent.replaceAll("_", " ")}</div><h2>{finding.title}</h2></div><span className={`ai-severity ${finding.severity}`}>{finding.severity}</span></div>
          <p>{finding.explanation}</p>
          <div className="ai-evidence"><strong>Evidence</strong>{Object.entries(finding.evidence).map(([key, value]) => <span key={key}>{key.replaceAll(/([A-Z])/g, " $1")}: {typeof value === "number" && key.endsWith("Minor") ? `₹${(value/100).toFixed(2)}` : value}</span>)}</div>
          <div className="ai-recommendation"><strong>Recommended next step</strong><p>{finding.recommendedAction}</p></div>
          <small>Recommendation only · No business record changed</small>
        </article>)}</div>
        <div className="panel ai-safety"><strong>Agent safety boundary</strong><p>{result.safety.note}</p><p>Future action execution will require a separate approval workflow, role authorization, idempotency and audit logging.</p></div>
      </>}
      {!result && <div className="panel empty-state"><h2>Ready to analyse your business</h2><p>Run the inventory, margin, sales-quality, procurement and business-health agents for the selected reporting period.</p></div>}
    </>}
  </DashboardShell>;
}
