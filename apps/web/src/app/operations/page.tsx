"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Session = { id: string; businessDate: string; status: string; openingCashMinor: number; expectedCashMinor: number | null; closingCashCountedMinor: number | null; varianceMinor: number | null };
type DrawerEvent = { id: string; eventType: string; amountDeltaMinor: number; occurredAt: number; note: string | null };
type DaySchedule = { dayOfWeek: number; isClosed: boolean; opensAt: string | null; closesAt: string | null };
const money = (minor: number) => `₹${(minor / 100).toFixed(2)}`;
const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function OperationsPage() {
  const { businessId, storeId, permissions } = useBusinessContext();
  const canManage = permissions.includes("stores.manage");
  const [session, setSession] = useState<Session | null>(null); const [events, setEvents] = useState<DrawerEvent[]>([]); const [schedule, setSchedule] = useState<DaySchedule[]>([]);
  const [cashEventType, setCashEventType] = useState("cash_in"); const [cashAmount, setCashAmount] = useState(""); const [cashNote, setCashNote] = useState("");
  const [opening, setOpening] = useState("0"); const [closing, setClosing] = useState("");
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!businessId || !storeId || !canManage) return;
    const [day, hours] = await Promise.all([
      apiRequest<{ currentDay: { session: Session; events: DrawerEvent[]; expectedCashMinor: number } | null }>("/operations/day/current", { businessId, storeId }),
      apiRequest<{ schedule: DaySchedule[] }>("/operations/schedule", { businessId, storeId })
    ]);
    setSession(day.currentDay?.session ?? null);
    setEvents(day.currentDay?.events ?? []);
    setSchedule(hours.schedule.length ? hours.schedule : Array.from({ length: 7 }, (_, dayOfWeek) => ({
      dayOfWeek, isClosed: dayOfWeek === 0, opensAt: dayOfWeek === 0 ? null : "09:00", closesAt: dayOfWeek === 0 ? null : "21:00"
    })));
  }, [businessId, storeId, canManage]);

  useEffect(() => { refresh().catch((e: unknown) => setError(e instanceof Error ? e.message : "Unable to load store operations.")); }, [refresh]);

  async function openDay(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError(""); setMessage("");
    try {
      await apiRequest("/operations/day/open", { method: "POST", businessId, storeId, body: { openingCashMinor: Math.round(Number(opening) * 100), idempotencyKey: crypto.randomUUID() } });
      setMessage("Store day opened."); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to open store day."); }
    finally { setLoading(false); }
  }
  async function closeDay(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError(""); setMessage("");
    try {
      await apiRequest("/operations/day/close", { method: "POST", businessId, storeId, body: { closingCashCountedMinor: Math.round(Number(closing) * 100), idempotencyKey: crypto.randomUUID() } });
      setMessage("Store day closed and cash variance calculated."); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to close store day."); }
    finally { setLoading(false); }
  }
  async function addCashEvent(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError(""); setMessage("");
    try {
      await apiRequest("/operations/cash-events", {
        method: "POST", businessId, storeId,
        body: { eventType: cashEventType, amountMinor: Math.round(Number(cashAmount) * 100), idempotencyKey: crypto.randomUUID(), note: cashNote || null }
      });
      setCashAmount(""); setCashNote(""); setMessage("Cash drawer event recorded."); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to record cash event."); }
    finally { setLoading(false); }
  }

  async function saveSchedule() {
    setLoading(true); setError(""); setMessage("");
    try {
      await apiRequest("/operations/schedule", { method: "PUT", businessId, storeId, body: { days: schedule } });
      setMessage("Weekly schedule saved.");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to save schedule."); }
    finally { setLoading(false); }
  }
  function updateDay(dayOfWeek: number, patch: Partial<DaySchedule>) {
    setSchedule((rows) => rows.map((day) => day.dayOfWeek === dayOfWeek ? { ...day, ...patch } : day));
  }

  return <DashboardShell title="Store operations" description="Configure local opening hours and reconcile the daily cash drawer.">
    {!canManage ? <div className="panel"><p className="helper-text">Your role does not have store operations management access.</p></div> : <>
    {error && <div className="inline-error">{error}</div>}{message && <div className="success-notice">{message}</div>}
    <div className="module-layout">
      <section className="panel"><div className="eyebrow">DAILY SESSION</div><h2>{session ? "Store day is open" : "Store day is closed"}</h2>
        {session ? <><div className="session-summary"><div><span>Business date</span><strong>{session.businessDate}</strong></div><div><span>Expected cash</span><strong>{money(session.expectedCashMinor ?? 0)}</strong></div></div>
          <form onSubmit={closeDay}><label className="field"><span>Counted closing cash (₹)</span><input type="number" min="0" step="0.01" required value={closing} onChange={(e) => setClosing(e.target.value)} /></label><button className="primary-button" disabled={loading}>Close store day</button></form>
          <div className="divider-line" /><div className="eyebrow">CASH DRAWER</div><h3 className="subsection-title">Record cash movement</h3>
          <form onSubmit={addCashEvent}>
            <label className="field"><span>Movement type</span><select value={cashEventType} onChange={(e) => setCashEventType(e.target.value)}><option value="cash_in">Cash in</option><option value="cash_out">Cash out</option><option value="cash_drop">Cash drop</option><option value="cash_payout">Cash payout</option></select></label>
            <label className="field"><span>Amount (₹)</span><input type="number" min="0.01" step="0.01" required value={cashAmount} onChange={(e) => setCashAmount(e.target.value)} /></label>
            <label className="field"><span>Note</span><input value={cashNote} onChange={(e) => setCashNote(e.target.value)} maxLength={500} /></label>
            <button className="secondary-button full-width" disabled={loading}>Record cash movement</button>
          </form>
          <div className="drawer-events"><div className="eyebrow">DRAWER LEDGER</div>{events.map((event) => <div className="receipt-line" key={event.id}><span>{event.eventType.replaceAll("_", " ")}<small>{event.note || new Date(event.occurredAt).toLocaleTimeString()}</small></span><strong className={event.amountDeltaMinor < 0 ? "negative-value" : "positive-value"}>{event.amountDeltaMinor > 0 ? "+" : ""}{money(event.amountDeltaMinor)}</strong></div>)}</div>
        </> :
          <form onSubmit={openDay}><p className="form-intro">Opening a session enables POS checkout and starts the cash drawer ledger.</p><label className="field"><span>Opening cash float (₹)</span><input type="number" min="0" step="0.01" required value={opening} onChange={(e) => setOpening(e.target.value)} /></label><button className="primary-button" disabled={loading}>Open store day</button></form>}
      </section>
      <section className="panel"><div className="panel-heading"><div><div className="eyebrow">WEEKLY HOURS</div><h2>Operating schedule</h2></div></div>
        <div className="schedule-list">{schedule.map((day) => <div className="schedule-row" key={day.dayOfWeek}><strong>{dayNames[day.dayOfWeek]}</strong><label className="check-field"><input type="checkbox" checked={day.isClosed} onChange={(e) => updateDay(day.dayOfWeek, { isClosed: e.target.checked, opensAt: e.target.checked ? null : "09:00", closesAt: e.target.checked ? null : "21:00" })} /> Closed</label>{!day.isClosed && <><input aria-label={`${dayNames[day.dayOfWeek]} opens at`} type="time" value={day.opensAt ?? "09:00"} onChange={(e) => updateDay(day.dayOfWeek, { opensAt: e.target.value })} /><input aria-label={`${dayNames[day.dayOfWeek]} closes at`} type="time" value={day.closesAt ?? "21:00"} onChange={(e) => updateDay(day.dayOfWeek, { closesAt: e.target.value })} /></>}</div>)}</div>
        <button className="secondary-button full-width" disabled={loading || schedule.length !== 7} onClick={saveSchedule}>Save weekly hours</button>
        <p className="helper-text">Times use the store timezone. Schedule does not automatically open or close the store yet.</p>
      </section>
    </div>
    </>}
  </DashboardShell>;
}
