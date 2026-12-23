"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient } from "@/lib/supabase";

export function AuthGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<"loading" | "ready" | "unconfigured">("loading");

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setState("unconfigured");
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (!data.session) router.replace("/login");
      else setState("ready");
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) router.replace("/login");
      else setState("ready");
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [router]);

  if (state === "unconfigured") {
    return <div className="config-notice"><strong>Supabase is not configured.</strong><p>Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to the web app environment.</p></div>;
  }
  if (state !== "ready") return <div className="loading-screen">Checking your session…</div>;
  return <>{children}</>;
}
