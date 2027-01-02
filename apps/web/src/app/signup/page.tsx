"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { getSupabaseClient } from "@/lib/supabase";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || (typeof window !== "undefined" ? window.location.origin : "https://kinbu.tradiantq.com");
  const emailRedirectTo = `${appUrl}/auth/callback?next=/continue`;
  function normalizeReferralCode(value: string) {
    return value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 32);
  }

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("ref");
    let stored = "";
    try { stored = window.sessionStorage.getItem("kinbu_referral_code") ?? ""; } catch { /* storage is optional */ }
    const initial = normalizeReferralCode(fromUrl ?? stored);
    setReferralCode(initial);
    try { if (initial) window.sessionStorage.setItem("kinbu_referral_code", initial); else if (fromUrl !== null) window.sessionStorage.removeItem("kinbu_referral_code"); } catch { /* optional storage */ }
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(""); setMessage("");
    if (password.length < 12) { setError("Use a password with at least 12 characters."); return; }
    if (password !== confirmPassword) { setError("The passwords do not match."); return; }
    const supabase = getSupabaseClient();
    if (!supabase) { setError("Authentication is not configured. Please contact info.tradiantq@gmail.com."); return; }
    setLoading(true);
    const { data, error: authError } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(), password,
      options: {
        data: { full_name: name.trim(), referral_code: referralCode || null, legal_acceptance: { terms_version: "2026-12-30", privacy_version: "2026-12-30", accepted_at: new Date().toISOString() } },
        emailRedirectTo
      }
    });
    setLoading(false);
    if (authError) { setError(authError.message); return; }
    if (data.session) { router.replace("/continue"); return; }
    setMessage("Account created. Check your inbox and spam folder, then open the verification link to activate your account.");
  }

  async function resendVerification() {
    const supabase = getSupabaseClient();
    if (!supabase || !email.trim()) { setError("Enter your email address first."); return; }
    setResending(true); setError("");
    const { error: resendError } = await supabase.auth.resend({
      type: "signup", email: email.trim().toLowerCase(),
      options: { emailRedirectTo }
    });
    setResending(false);
    if (resendError) setError(resendError.message);
    else setMessage("If the account can receive a verification email, a new link has been sent.");
  }

  return (
    <main className="auth-layout">
      <section className="auth-brand-panel"><Link href="/" className="app-brand"><span className="app-brand-mark">K</span><span>Kinbu — Business OS</span></Link><div><div className="eyebrow light">GET STARTED</div><h1>Your store.<br />One operating system.</h1><p>Create your owner account, verify your email and set up your first business workspace.</p></div><span className="auth-footnote">Kinbu by TradiantQ</span></section>
      <section className="auth-form-panel"><form className="auth-card" onSubmit={submit}><div className="eyebrow">CREATE ACCOUNT</div><h2>Sign up for Kinbu</h2><p className="form-intro">Start with your business owner account.</p>
        <label className="field"><span>Your name</span><input type="text" autoComplete="name" required minLength={2} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="field"><span>Email address</span><input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="field"><span>Partner / Referral Code (optional)</span><input type="text" autoComplete="off" maxLength={32} value={referralCode} onChange={(event) => {
          const value = normalizeReferralCode(event.target.value);
          setReferralCode(value);
          try { if (value) window.sessionStorage.setItem("kinbu_referral_code", value); else window.sessionStorage.removeItem("kinbu_referral_code"); } catch { /* optional storage */ }
        }} placeholder="e.g. KNB-RAHUL" /></label>
        <label className="field"><span>Password (12 characters minimum)</span><input type="password" autoComplete="new-password" minLength={12} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <label className="field"><span>Confirm password</span><input type="password" autoComplete="new-password" minLength={12} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
        <label className="legal-consent"><input type="checkbox" required /> <span>I agree to the <Link href="/terms-and-conditions">Terms & Conditions</Link> and acknowledge the <Link href="/privacy-policy">Privacy Policy</Link>.</span></label>
        {error && <div className="inline-error" role="alert">{error}</div>}{message && <div className="success-notice" role="status">{message}</div>}
        <button className="primary-button" disabled={loading}>{loading ? "Creating account…" : "Create account"}</button>
        {message && <button type="button" className="secondary-button" onClick={resendVerification} disabled={resending}>{resending ? "Sending…" : "Resend verification email"}</button>}
        <p className="auth-switch">Already registered? <Link href="/login">Sign in</Link></p>
      </form></section>
    </main>
  );
}
