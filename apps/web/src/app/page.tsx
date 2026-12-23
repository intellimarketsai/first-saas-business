"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient } from "@/lib/supabase";

export default function HomePage() {
  const router = useRouter();
  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) { router.replace("/login"); return; }
    supabase.auth.getSession().then(({ data }) => router.replace(data.session ? "/dashboard" : "/login"));
  }, [router]);
  return <div className="loading-screen">Opening Business OS…</div>;
}
