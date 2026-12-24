"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getSupabaseClient } from "@/lib/supabase";

type GateState = "loading" | "ready" | "unverified" | "unconfigured" | "error";

export function AuthGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<GateState>("loading");
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [resending, setResending] = useState(false);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) { setState("unconfigured"); return; }
    let active = true;
    const applySession = (session: { user: { email?: string; email_confirmed_at?: string } } | null) => {
      if (!active) return;
      if (!session) {
        const next = pathname && pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : "";
        router.replace(`/login${next}`);
        return;
      }
      setEmail(session.user.email ?? "");
      setState(session.user.email_confirmed_at ? "ready" : "unverified");
    };
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) { setError("Unable to validate your session. Please sign in again."); setState("error"); return; }
      applySession(data.session);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => applySession(session));
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [pathname, router]);

  async function resendVerification() {
    const supabase = getSupabaseClient();
    if (!supabase || !email) return;
    setResending(true); setError(""); setNotice("");
    const { error: resendError } = await supabase.auth.resend({
      type: "signup", email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=/continue` }
    });
    setResending(false);
    if (resendError) setError(resendError.message);
    else setNotice("If this account is eligible, a new verification email has been sent.");
  }

  if (state === "unconfigured") {
    return <div className="config-notice"><strong>Authentication is not configured.</strong><p>Add the public Supabase URL and anon key to the web app environment.</p></div>;
  }
  if (state === "error") return <main className="onboarding-page"><section className="onboarding-card"><h1>Session check failed</h1><p>{error}</p><Link href="/login">Sign in again</Link></section></main>;
  if (state === "unverified") {
    return <main className="onboarding-page"><section className="onboarding-card"><div className="eyebrow">EMAIL VERIFICATION</div><h1>Verify your email</h1><p className="form-intro">Your account exists, but business access stays locked until your email address is verified.</p><p>{email}</p>{error && <div className="inline-error" role="alert">{error}</div>}{notice && <div className="success-notice" role="status">{notice}</div>}<button className="primary-button" onClick={resendVerification} disabled={resending}>{resending ? "Sending…" : "Resend verification email"}</button><p className="auth-switch"><Link href="/login">Back to sign in</Link></p></section></main>;
  }
  if (state !== "ready") return <div className="loading-screen">{error || "Checking your secure session…"}</div>;
  return <>{children}</>;
}
