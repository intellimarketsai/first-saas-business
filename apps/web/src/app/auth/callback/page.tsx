"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient } from "@/lib/supabase";

export default function AuthCallbackPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    async function finish() {
      const params = new URLSearchParams(window.location.search);
      const providerError = params.get("error_description") || params.get("error");
      if (providerError) { setError(providerError.replaceAll("+", " ")); return; }
      const supabase = getSupabaseClient();
      if (!supabase) { setError("Authentication is not configured."); return; }
      // The Supabase browser client validates and exchanges callback codes during initialization.
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !data.session) { setError("The verification link could not establish a session. Please sign in after verifying your email."); return; }
      const next = params.get("next");
      const destination = next && next.startsWith("/") && !next.startsWith("//") ? next : "/continue";
      if (active) router.replace(destination);
    }
    void finish();
    return () => { active = false; };
  }, [router]);
  return <main className="loading-screen">{error ? <section className="onboarding-card"><h1>Unable to finish verification</h1><p>{error}</p><Link href="/login">Go to sign in</Link><p><Link href="/signup">Create account / resend verification</Link></p></section> : "Verifying your account…"}</main>;
}
