"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGate } from "@/components/auth-gate";
import { apiRequest } from "@/lib/api";

function ContinueSetup() {
  const router = useRouter();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    apiRequest<{ businesses: Array<{ id: string }> }>("/businesses")
      .then(({ businesses }) => { if (active) router.replace(businesses.length ? "/dashboard" : "/onboarding"); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Unable to load your workspace."); });
    return () => { active = false; };
  }, [router]);
  return <main className="loading-screen">{error ? <><p>{error}</p><a href="/login">Return to sign in</a></> : "Preparing your workspace…"}</main>;
}

export default function ContinuePage() {
  return <AuthGate><ContinueSetup /></AuthGate>;
}
