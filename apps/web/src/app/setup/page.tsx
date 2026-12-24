"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

type Step = { key: string; title: string; required: boolean; complete: boolean; href: string; detail?: string };
type Readiness = { business: { name: string; businessType: string | null; legalName: string | null; phone: string | null; email: string | null; gstin: string | null }; steps: Step[]; requiredSteps: number; completedRequiredSteps: number; readyForGoLive: boolean; progressPercent: number };
const businessTypes = [{value:"supermarket",label:"Supermarket"},{value:"grocery",label:"Grocery store"},{value:"department_store",label:"Departmental store"},{value:"convenience_store",label:"Convenience store"},{value:"other",label:"Other retail"}];

export default function SetupPage() {
  const { businessId, storeId } = useBusinessContext();
  const [data,setData]=useState<Readiness|null>(null);
  const [businessType,setBusinessType]=useState("");
  const [legalName,setLegalName]=useState("");
  const [phone,setPhone]=useState("");
  const [email,setEmail]=useState("");
  const [gstin,setGstin]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const load=useCallback(async()=>{
    if(!businessId||!storeId)return;
    try{
      const result=await apiRequest<Readiness>("/setup/readiness",{businessId,storeId});
      setData(result);
      setBusinessType(result.business?.businessType??"");
      setLegalName(result.business?.legalName??"");
      setPhone(result.business?.phone??"");
      setEmail(result.business?.email??"");
      setGstin(result.business?.gstin??"");
    }catch(e){setError(e instanceof Error?e.message:"Unable to load setup progress.");}
  },[businessId,storeId]);
  useEffect(()=>{void load();},[load]);
  async function saveProfile(event:React.FormEvent){
    event.preventDefault();setBusy(true);setError("");setMessage("");
    try{
      await apiRequest("/business-profile",{businessId,method:"PUT",body:{businessType,legalName,phone,email,gstin}});
      setMessage("Business profile saved.");await load();
    }catch(e){setError(e instanceof Error?e.message:"Unable to save business profile.");}
    finally{setBusy(false);}
  }
  async function markDone(key:string){
    setBusy(true);setError("");setMessage("");
    try{
      await apiRequest(`/setup/steps/${key}`,{businessId,method:"PUT",body:{payload:{confirmed:true}}});
      setMessage("Setup step recorded.");await load();
    }catch(e){setError(e instanceof Error?e.message:"Unable to save setup step.");}
    finally{setBusy(false);}
  }
  return <DashboardShell title="Store setup" description="Complete the guided checklist before you start live retail operations.">
    {error&&<div className="inline-error" role="alert">{error}</div>}
    {message&&<div className="success-banner" role="status">{message}</div>}
    {data&&<>
      <section className="panel">
        <div className="panel-heading"><div><div className="eyebrow">GO-LIVE READINESS</div><h2>{data.readyForGoLive?"Your store is ready for the final review":"Complete your store setup"}</h2></div><strong>{data.progressPercent}%</strong></div>
        <div style={{height:10,background:"var(--border,#e5e7eb)",borderRadius:99,overflow:"hidden"}}><div style={{height:"100%",width:`${data.progressPercent}%`,background:"var(--accent,#2563eb)"}}/></div>
        <p className="helper-text">{data.completedRequiredSteps} of {data.requiredSteps} required steps completed. Optional steps can be finished later.</p>
        {data.readyForGoLive&&<div className="success-banner">Required setup checks are complete. Run one final POS and receipt test before processing real sales.</div>}
      </section>
      <section className="panel">
        <div className="eyebrow">STEP 1 · BUSINESS IDENTITY</div><h2>Business profile</h2>
        <form onSubmit={saveProfile} className="form-grid">
          <label className="field"><span>Business type</span><select required value={businessType} onChange={e=>setBusinessType(e.target.value)}><option value="">Select business type</option>{businessTypes.map(t=><option value={t.value} key={t.value}>{t.label}</option>)}</select></label>
          <label className="field"><span>Legal / registered name</span><input maxLength={180} value={legalName} onChange={e=>setLegalName(e.target.value)} placeholder="Optional registered name"/></label>
          <label className="field"><span>Business phone</span><input maxLength={24} value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+91..."/></label>
          <label className="field"><span>Business email</span><input type="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} placeholder="accounts@example.com"/></label>
          <label className="field"><span>GSTIN (if registered)</span><input maxLength={15} value={gstin} onChange={e=>setGstin(e.target.value.toUpperCase())} placeholder="15-character GSTIN"/></label>
          <button className="primary-button" disabled={busy||!businessType}>{busy?"Saving…":"Save business profile"}</button>
        </form>
      </section>
      <section className="panel">
        <div className="eyebrow">SETUP CHECKLIST</div><h2>Configure your store</h2>
        <div className="setup-checklist">{data.steps.map((step,index)=><div className="setup-check-row" key={step.key}>
          <span className={step.complete?"setup-check complete":"setup-check"}>{step.complete?"✓":String(index+1).padStart(2,"0")}</span>
          <div className="setup-check-copy"><strong>{step.title}</strong><small>{step.detail??(step.required?"Required before go-live":"Optional setup")}</small></div>
          <span className={step.required?"status-pill":"muted"}>{step.complete?"Complete":step.required?"Required":"Optional"}</span>
          {step.key==="pos_test"&&!step.complete?<button className="secondary-button" disabled={busy} onClick={()=>markDone("pos_test")}>Record POS test</button>:step.key==="finance"&&!step.complete?<button className="secondary-button" disabled={busy} onClick={()=>markDone("finance")}>Confirm reviewed</button>:<Link className="text-link" href={step.href}>{step.complete?"Review":"Open"} →</Link>}
        </div>)}</div>
      </section>
      <section className="panel">
        <div className="eyebrow">BEFORE GO-LIVE</div><h2>Operational safety checks</h2>
        <ul><li>Import product data and resolve duplicate SKU/barcode rows.</li><li>Verify purchase cost, selling price, HSN and GST settings against source records.</li><li>Enter opening stock only after a physical count.</li><li>Confirm cashier roles and store access.</li><li>Test scanner input and receipt printer on the actual checkout device.</li><li>Run a test bill, verify totals and void/refund the test according to your test procedure.</li><li>Confirm backups, monitoring and restore procedures before production use.</li></ul>
      </section>
    </>}
  </DashboardShell>;
}
