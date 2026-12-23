"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { getSupabaseClient } from "@/lib/supabase";

export default function SignupPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(""); setMessage("");
    const supabase = getSupabaseClient();
    if (!supabase) { setError("Supabase is not configured for this environment."); return; }
    setLoading(true);
    const { error: authError } = await supabase.auth.signUp({
      email, password,
      options: { emailRedirectTo: `${window.location.origin}/login` }
    });
    setLoading(false);
    if (authError) setError(authError.message);
    else setMessage("Account created. Check your email to verify your address, then sign in.");
  }

  return (
    <main className="auth-layout">
      <section className="auth-brand-panel"><Link href="/" className="app-brand"><span className="app-brand-mark">B</span><span>Business OS</span></Link><div><div className="eyebrow light">GET STARTED</div><h1>Your store.<br />One operating system.</h1><p>Create your account first. You can set up your business and first store after email verification.</p></div><span className="auth-footnote">Authentication is handled by Supabase.</span></section>
      <section className="auth-form-panel"><form className="auth-card" onSubmit={submit}><div className="eyebrow">CREATE ACCOUNT</div><h2>Sign up</h2><p className="form-intro">Use an email address you can verify.</p>
        <label className="field"><span>Email address</span><input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="field"><span>Password</span><input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {error && <div className="inline-error">{error}</div>}{message && <div className="success-notice">{message}</div>}
        <button className="primary-button" disabled={loading}>{loading ? "Creating account…" : "Create account"}</button>
        <p className="auth-switch">Already registered? <Link href="/login">Sign in</Link></p>
      </form></section>
    </main>
  );
}
