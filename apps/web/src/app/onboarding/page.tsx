"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AuthGate } from "@/components/auth-gate";
import { useBusinessContext } from "@/components/business-context";
import { apiRequest } from "@/lib/api";
import { getSupabaseClient } from "@/lib/supabase";

function OnboardingForm() {
  const router = useRouter();
  const { setSelection } = useBusinessContext();
  const [businessName, setBusinessName] = useState("");
  const [storeName, setStoreName] = useState("Main Store");
  const [storeCode, setStoreCode] = useState("MAIN");
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest<{ businesses: Array<{ id: string }> }>("/businesses"),
      getSupabaseClient()?.auth.getUser()
    ]).then(([result, auth]) => {
      if (!active) return;
      if (result.businesses.length) { router.replace("/dashboard"); return; }
      const fullName = auth?.data.user?.user_metadata?.full_name;
      if (typeof fullName === "string" && fullName.trim()) setBusinessName(fullName.trim() + "'s Business");
      const metadataReferral = auth?.data.user?.user_metadata?.referral_code;
      let storedReferral = "";
      try { storedReferral = window.sessionStorage.getItem("kinbu_referral_code") ?? ""; } catch { /* optional storage */ }
      const referral = typeof metadataReferral === "string" ? metadataReferral : storedReferral;
      setReferralCode(referral.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 32) || null);
      setChecking(false);
    }).catch((reason: unknown) => {
      if (active) { setError(reason instanceof Error ? reason.message : "Unable to verify your onboarding status."); setChecking(false); }
    });
    return () => { active = false; };
  }, [router]);

  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (!businessName.trim() || !storeName.trim() || !storeCode.trim()) { setError("Complete all required fields."); return; }
    setLoading(true);
    try {
      const result = await apiRequest<{ business: { id: string }; store: { id: string } }>("/businesses", {
        method: "POST",
        body: { businessName: businessName.trim(), storeName: storeName.trim(), storeCode: storeCode.trim().toUpperCase(), currencyCode: "INR", timeZone: "Asia/Kolkata", referral_code: referralCode }
      });
      try { window.sessionStorage.removeItem("kinbu_referral_code"); } catch { /* optional storage */ }
      setSelection(result.business.id, result.store.id);
      router.replace("/setup");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to create your business.");
    } finally { setLoading(false); }
  }

  if (checking) return <main className="loading-screen">Checking your account and workspace…</main>;
  return <main className="onboarding-page"><div className="onboarding-card"><div className="eyebrow">FIRST-TIME SETUP · STEP 1 OF 1</div><h1>Create your workspace</h1><p className="form-intro">Your verified account becomes the owner of this business. Business, first store and owner access are created together.</p>
    <form onSubmit={submit}>
      <label className="field"><span>Business name</span><input required maxLength={180} value={businessName} onChange={(event) => setBusinessName(event.target.value)} placeholder="e.g. Northstar Retail" /></label>
      <label className="field"><span>First store name</span><input required maxLength={180} value={storeName} onChange={(event) => setStoreName(event.target.value)} /></label>
      <label className="field"><span>Store code</span><input required maxLength={40} value={storeCode} onChange={(event) => setStoreCode(event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))} /></label>
      <div className="setup-note">Initial currency: INR · Store timezone: Asia/Kolkata · Owner role: full business access</div>
      {error && <div className="inline-error" role="alert">{error}</div>}
      <button className="primary-button" disabled={loading}>{loading ? "Creating workspace…" : "Create business and first store"}</button>
    </form>
  </div></main>;
}

export default function OnboardingPage() {
  return <AuthGate><OnboardingForm /></AuthGate>;
}
