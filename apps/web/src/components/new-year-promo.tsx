"use client";

import { useEffect, useState } from "react";

const START_AT = Date.parse("2027-01-01T00:00:00+05:30");
const END_AT = Date.parse("2027-02-01T00:00:00+05:30");

function usePromoActive() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const check = () => setActive(
      process.env.NEXT_PUBLIC_NEW_YEAR_PROMO_ENABLED !== "false" &&
      process.env.NEXT_PUBLIC_NEW_YEAR_PROMO_ENABLED !== "0" &&
      Date.now() >= START_AT && Date.now() < END_AT
    );
    check();
    const timer = window.setInterval(check, 30000);
    return () => window.clearInterval(timer);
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
