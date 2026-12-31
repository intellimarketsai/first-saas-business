"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { getSupabaseClient } from "@/lib/supabase";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) { setError("Authentication is not configured. Please contact info.tradiantq@gmail.com."); return; }
    let active = true;
    const isRecoveryRedirect = window.location.hash.includes("type=recovery") || new URLSearchParams(window.location.search).get("type") === "recovery";
    if (isRecoveryRedirect) setReady(true);
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (active && event === "PASSWORD_RECOVERY") setReady(true);
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (password.length < 12) { setError("Use a password with at least 12 characters."); return; }
    if (password !== confirmPassword) { setError("The passwords do not match."); return; }
    const supabase = getSupabaseClient();
    if (!supabase) { setError("Authentication is not configured."); return; }
    setLoading(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (updateError) { setError(updateError.message); return; }
    await supabase.auth.signOut();
    router.replace("/login?password-reset=success");
  }
  return <main className="auth-layout"><section className="auth-brand-panel"><Link href="/" className="app-brand"><span className="app-brand-mark">K</span><span>Kinbu — Business OS</span></Link><div><div className="eyebrow light">ACCOUNT SECURITY</div><h1>Choose a new<br />password.</h1><p>Use a unique password that you do not use on another service.</p></div></section><section className="auth-form-panel"><form className="auth-card" onSubmit={submit}><div className="eyebrow">NEW PASSWORD</div><h2>Reset password</h2><p className="form-intro">{ready ? "Set a new password for your account." : "Open the password reset link from your email to continue."}</p>{ready ? <><label className="field"><span>New password (12 characters minimum)</span><input type="password" autoComplete="new-password" minLength={12} required value={password} onChange={(event) => setPassword(event.target.value)} /></label><label className="field"><span>Confirm new password</span><input type="password" autoComplete="new-password" minLength={12} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label></> : <p className="auth-switch"><Link href="/forgot-password">Request another reset link</Link></p>}{error && <div className="inline-error" role="alert">{error}</div>}{ready && <button className="primary-button" disabled={loading}>{loading ? "Updating…" : "Update password"}</button>}<p className="auth-switch"><Link href="/login">Back to sign in</Link></p></form></section></main>;
}
