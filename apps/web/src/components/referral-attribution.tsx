"use client";

import { useEffect } from "react";

function normalizeReferralCode(value: string | null) {
  return (value ?? "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 32);
}

export function ReferralAttributionCapture() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("ref")) return;
    const code = normalizeReferralCode(params.get("ref"));
    try {
      if (code) window.sessionStorage.setItem("kinbu_referral_code", code);
      else window.sessionStorage.removeItem("kinbu_referral_code");
    } catch { /* referral capture must never block navigation */ }
  }, []);
  return null;
}
