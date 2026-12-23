"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthGate } from "@/components/auth-gate";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";

export default function OnboardingPage() {
  const router = useRouter();
  const { setSelection } = useBusinessContext();
  const [businessName, setBusinessName] = useState("");
  const [storeName, setStoreName] = useState("Main Store");
  const [storeCode, setStoreCode] = useState("MAIN");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setLoading(true);
    try {
      const result = await apiRequest<{ business: { id: string }; store: { id: string } }>("/businesses", {
        method: "POST",
        body: { businessName, storeName, storeCode, currencyCode: "INR", timeZone: "Asia/Kolkata" }
      });
      setSelection(result.business.id, result.store.id);
      router.replace("/dashboard");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to create your business.");
    } finally { setLoading(false); }
  }

  return <AuthGate><main className="onboarding-page"><div className="onboarding-card"><div className="eyebrow">FIRST-TIME SETUP</div><h1>Create your workspace</h1><p className="form-intro">Set up the business and its first store. You can add branches and team members later.</p>
    <form onSubmit={submit}>
      <label className="field"><span>Business name</span><input required maxLength={160} value={businessName} onChange={(event) => setBusinessName(event.target.value)} placeholder="e.g. Northstar Retail" /></label>
      <label className="field"><span>First store name</span><input required maxLength={120} value={storeName} onChange={(event) => setStoreName(event.target.value)} /></label>
      <label className="field"><span>Store code</span><input required maxLength={24} value={storeCode} onChange={(event) => setStoreCode(event.target.value.toUpperCase())} /></label>
      <div className="setup-note">Initial currency: INR · Store timezone: Asia/Kolkata</div>
      {error && <div className="inline-error">{error}</div>}
      <button className="primary-button" disabled={loading}>{loading ? "Creating workspace…" : "Create business and store"}</button>
    </form>
  </div></main></AuthGate>;
}
