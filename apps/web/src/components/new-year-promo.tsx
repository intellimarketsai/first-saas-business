"use client";

import { useEffect, useState } from "react";

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || (process.env.NODE_ENV === "development" ? "http://localhost:4000" : "")).replace(/\/$/, "");

function usePromoActive() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!API_BASE_URL) return;
    let mounted = true;
    const refresh = () => {
      fetch(`${API_BASE_URL}/promo-status`, { cache: "no-store" })
        .then((response) => response.ok ? response.json() : null)
        .then((state: { active?: boolean } | null) => { if (mounted) setActive(state?.active === true); })
        .catch(() => { if (mounted) setActive(false); });
    };
    refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, []);
  return active;
}

export function NewYearPromoBanner({ compact = false }: { compact?: boolean }) {
  const active = usePromoActive();
  if (!active) return null;
  return <div className={compact ? "new-year-promo compact" : "new-year-promo"} role="status">
    <span aria-hidden="true">✦</span> Happy New Year 2027 — Scale (Unlimited) is FREE for all stores from 1 Jan to 1 Feb 2027.
  </div>;
}

export function NewYearPromoTag() {
  const active = usePromoActive();
  if (!active) return null;
  return <div className="new-year-scale-tag"><span>FREE till 1 Feb</span><small>Regular price ₹3,999/mo resumes after 1 Feb 2027.</small></div>;
}
