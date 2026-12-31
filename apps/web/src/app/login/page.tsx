"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { getSupabaseClient } from "@/lib/supabase";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const supabase = getSupabaseClient();
    if (!supabase) { setError("Authentication is not configured. Please contact Kinbu support at info.tradiantq@gmail.com."); return; }
    setLoading(true);
    const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setLoading(false);
    if (authError) {
      setError(authError.message.toLowerCase().includes("email not confirmed")
        ? "Please verify your email address before signing in. Open the verification email or request a new one."
        : "Unable to sign in with those credentials. Check your email and password.");
      return;
    }
    router.replace("/continue");
  }

  return (
    <main className="auth-layout">
      <section className="auth-brand-panel"><Link href="/" className="app-brand"><span className="app-brand-mark">K</span><span>Kinbu — Business OS</span></Link><div><div className="eyebrow light">RETAIL BUSINESS OS</div><h1>Run your store<br />with clarity.</h1><p>Sales, inventory, purchasing, finance and daily operations in one connected workspace.</p></div><span className="auth-footnote">Kinbu by TradiantQ</span></section>
      <section className="auth-form-panel"><form className="auth-card" onSubmit={submit}><div className="eyebrow">WELCOME BACK</div><h2>Sign in to Kinbu</h2><p className="form-intro">Use your verified business account.</p>
        <label className="field"><span>Email address</span><input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="field"><span>Password</span><input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {error && <div className="inline-error" role="alert">{error}</div>}
        <button className="primary-button" disabled={loading}>{loading ? "Signing in…" : "Sign in"}</button>
        <p className="auth-switch"><Link href="/forgot-password">Forgot your password?</Link></p>
        <p className="auth-switch">New to Kinbu? <Link href="/signup">Create an account</Link></p>
        <p className="auth-switch"><Link href="/terms-and-conditions">Terms & Conditions</Link> · <Link href="/privacy-policy">Privacy Policy</Link> · <Link href="/refund-cancellation-policy">Refunds & cancellation</Link></p>
      </form></section>
    </main>
  );
}
