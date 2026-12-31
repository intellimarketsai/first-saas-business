"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { getSupabaseClient } from "@/lib/supabase";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || (typeof window !== "undefined" ? window.location.origin : "https://kinbu.tradiantq.com");
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setMessage("");
    const supabase = getSupabaseClient();
    if (!supabase) { setError("Authentication is not configured. Please contact info.tradiantq@gmail.com."); return; }
    setLoading(true);
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${appUrl}/reset-password`
    });
    setLoading(false);
    if (resetError) setError(resetError.message);
    else setMessage("If an account exists for that address, a password reset link has been sent.");
  }
  return <main className="auth-layout"><section className="auth-brand-panel"><Link href="/" className="app-brand"><span className="app-brand-mark">K</span><span>Kinbu — Business OS</span></Link><div><div className="eyebrow light">ACCOUNT RECOVERY</div><h1>Get back<br />to business.</h1><p>Request a secure password reset link for your account.</p></div></section><section className="auth-form-panel"><form className="auth-card" onSubmit={submit}><div className="eyebrow">PASSWORD RESET</div><h2>Forgot password?</h2><p className="form-intro">Enter the email address used for your account.</p><label className="field"><span>Email address</span><input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>{error && <div className="inline-error" role="alert">{error}</div>}{message && <div className="success-notice" role="status">{message}</div>}<button className="primary-button" disabled={loading}>{loading ? "Sending…" : "Send reset link"}</button><p className="auth-switch"><Link href="/login">Back to sign in</Link></p></form></section></main>;
}
