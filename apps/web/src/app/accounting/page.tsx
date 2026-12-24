"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Account={id:string;code:string;name:string;accountType:string;normalBalance:string};
type Journal={id:string;entryNumber:string;entryDate:string;description:string;reversalOfId:string|null;lines:Array<{line:{debitMinor:number;creditMinor:number};accountCode:string;accountName:string}>};
type Trial={accounts:Array<{accountCode:string;accountName:string;debitBalanceMinor:number;creditBalanceMinor:number}>;totalDebitBalanceMinor:number;totalCreditBalanceMinor:number};
type Pnl={revenueMinor:number;expensesMinor:number;netProfitMinor:number};
type Sheet={assetsMinor:number;liabilitiesMinor:number;equityMinor:number;balanced:boolean};
const money=(v:number)=>`₹${(v/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const today=()=>new Date().toISOString().slice(0,10);

export default function AccountingPage(){
  const {businessId,storeId,permissions}=useBusinessContext();
  const allowed=permissions.includes("finance.manage");
  const [accounts,setAccounts]=useState<Account[]>([]);
  const [entries,setEntries]=useState<Journal[]>([]);
  const [trial,setTrial]=useState<Trial|null>(null);
  const [pnl,setPnl]=useState<Pnl|null>(null);
  const [sheet,setSheet]=useState<Sheet|null>(null);
  const [description,setDescription]=useState("");
  const [date,setDate]=useState(today());
  const [debitCode,setDebitCode]=useState("6000");
  const [creditCode,setCreditCode]=useState("1000");
  const [amount,setAmount]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const refresh=useCallback(async()=>{
    if(!businessId||!storeId||!allowed)return;
    const [a,j,t,p,b]=await Promise.all([
      apiRequest<{accounts:Account[]}>("/accounting/accounts",{businessId,storeId}),
      apiRequest<{entries:Journal[]}>("/accounting/journals?limit=30",{businessId,storeId}),
      apiRequest<Trial>(`/accounting/reports/trial-balance?asOf=${today()}`,{businessId,storeId}),
      apiRequest<Pnl>(`/accounting/reports/profit-and-loss?from=${today().slice(0,4)}-01-01&to=${today()}`,{businessId,storeId}),
      apiRequest<Sheet>(`/accounting/reports/balance-sheet?asOf=${today()}`,{businessId,storeId})
    ]);
    setAccounts(a.accounts);setEntries(j.entries);setTrial(t);setPnl(p);setSheet(b);
    if(a.accounts.length){if(!a.accounts.some(x=>x.code===debitCode))setDebitCode(a.accounts[0].code);if(!a.accounts.some(x=>x.code===creditCode))setCreditCode(a.accounts[1]?.code??a.accounts[0].code);}
  },[businessId,storeId,allowed,debitCode,creditCode]);
  useEffect(()=>{refresh().catch(e=>setError(e instanceof Error?e.message:"Unable to load accounting data."));},[refresh]);
  async function submit(e:FormEvent){
    e.preventDefault();setBusy(true);setError("");setNotice("");
    try{
      const minor=Math.round(Number(amount)*100);
      await apiRequest("/accounting/journals",{method:"POST",businessId,storeId,body:{entryDate:date,description,idempotencyKey:crypto.randomUUID(),lines:[{accountCode:debitCode,debitMinor:minor},{accountCode:creditCode,creditMinor:minor}]}});
      setDescription("");setAmount("");setNotice("Journal entry posted.");await refresh();
    }catch(err){setError(err instanceof Error?err.message:"Unable to post journal entry.");}finally{setBusy(false);}
  }
  async function reverse(id:string){
    if(!window.confirm("Post a reversing journal entry? The original entry will remain unchanged."))return;
    setBusy(true);setError("");setNotice("");
    try{await apiRequest(`/accounting/journals/${id}/reverse`,{method:"POST",businessId,storeId});setNotice("Reversal posted.");await refresh();}
    catch(err){setError(err instanceof Error?err.message:"Unable to reverse journal.");}finally{setBusy(false);}
  }
  return <DashboardShell title="Finance & accounting" description="Double-entry ledger, management reports and controlled journal corrections.">
    {!allowed?<section className="panel"><p>Your role does not have finance access.</p></section>:<>
      {error&&<div className="inline-error">{error}</div>}{notice&&<div className="success-notice">{notice}</div>}
      <section className="summary-grid">
        <article className="summary-card"><span>Revenue · YTD</span><strong>{money(pnl?.revenueMinor??0)}</strong></article>
        <article className="summary-card"><span>Expenses · YTD</span><strong>{money(pnl?.expensesMinor??0)}</strong></article>
        <article className="summary-card"><span>Net profit · YTD</span><strong>{money(pnl?.netProfitMinor??0)}</strong></article>
        <article className="summary-card"><span>Balance sheet</span><strong>{sheet?.balanced?"Balanced":"Check ledger"}</strong></article>
      </section>
      <div className="module-layout accounting-layout">
        <section className="panel form-panel"><div className="eyebrow">MANUAL JOURNAL</div><h2>Post an adjustment</h2>
          <form onSubmit={submit}>
            <label className="field"><span>Entry date</span><input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label>
            <label className="field"><span>Description</span><input required maxLength={500} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Describe the adjustment"/></label>
            <label className="field"><span>Debit account</span><select value={debitCode} onChange={e=>setDebitCode(e.target.value)}>{accounts.map(a=><option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}</select></label>
            <label className="field"><span>Credit account</span><select value={creditCode} onChange={e=>setCreditCode(e.target.value)}>{accounts.map(a=><option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}</select></label>
            <label className="field"><span>Amount (₹)</span><input type="number" min="0.01" step="0.01" required value={amount} onChange={e=>setAmount(e.target.value)}/></label>
            <p className="helper-text">This creates equal debit and credit lines. Entries are immutable; correct mistakes by posting a reversal.</p>
            <button className="primary-button" disabled={busy||!accounts.length}>{busy?"Saving…":"Post journal entry"}</button>
          </form>
        </section>
        <section className="panel"><div className="eyebrow">TRIAL BALANCE</div><h2>Account balances</h2>
          <div className="table-scroll"><table className="data-table"><thead><tr><th>Account</th><th>Debit</th><th>Credit</th></tr></thead><tbody>{trial?.accounts.map(a=><tr key={a.accountCode}><td><strong>{a.accountCode}</strong> · {a.accountName}</td><td>{a.debitBalanceMinor?money(a.debitBalanceMinor):"—"}</td><td>{a.creditBalanceMinor?money(a.creditBalanceMinor):"—"}</td></tr>)}</tbody><tfoot><tr><th>Total</th><th>{money(trial?.totalDebitBalanceMinor??0)}</th><th>{money(trial?.totalCreditBalanceMinor??0)}</th></tr></tfoot></table></div>
          <p className="helper-text">Assets: {money(sheet?.assetsMinor??0)} · Liabilities: {money(sheet?.liabilitiesMinor??0)} · Equity incl. current earnings: {money(sheet?.equityMinor??0)}</p>
        </section>
      </div>
      <section className="panel accounting-journals"><div className="eyebrow">GENERAL JOURNAL</div><h2>Recent entries</h2>
        {entries.length===0?<p className="helper-text">No journal entries yet.</p>:<div className="table-scroll"><table className="data-table"><thead><tr><th>Date / number</th><th>Description</th><th>Lines</th><th>Action</th></tr></thead><tbody>{entries.map(entry=><tr key={entry.id}><td>{entry.entryDate}<br/><small>{entry.entryNumber}</small></td><td>{entry.description}</td><td>{entry.lines.map((l,i)=><div key={i}>{l.accountCode} · {l.accountName}: {l.line.debitMinor? `Dr ${money(l.line.debitMinor)}`:`Cr ${money(l.line.creditMinor)}`}</div>)}</td><td>{entry.reversalOfId?<span className="status-pill">Reversal</span>:<button className="secondary-button" disabled={busy||entries.some(x=>x.reversalOfId===entry.id)} onClick={()=>reverse(entry.id)}>Reverse</button>}</td></tr>)}</tbody></table></div>}
      </section>
    </>}
  </DashboardShell>;
}
