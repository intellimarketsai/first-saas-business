export const NEW_YEAR_PROMO_START_AT = "2027-01-01T00:00:00+05:30";
export const NEW_YEAR_PROMO_END_AT = "2027-02-01T00:00:00+05:30";
export const NEW_YEAR_PROMO_PLAN_CODE = "scale";

export type NewYearPromoState = {
  active: boolean;
  startAt: string;
  endAt: string;
  planCode: typeof NEW_YEAR_PROMO_PLAN_CODE;
  remainingDays: number;
};

export function isNewYearPromoActive(now: Date = new Date(), enabled?: string): boolean {
  const flag = enabled ?? (typeof process !== "undefined" ? process.env.NEW_YEAR_PROMO_ENABLED : undefined);
  if (flag?.trim().toLowerCase() === "false" || flag?.trim() === "0") return false;
  const timestamp = now.getTime();
  return timestamp >= Date.parse(NEW_YEAR_PROMO_START_AT) && timestamp < Date.parse(NEW_YEAR_PROMO_END_AT);
}

export function getNewYearPromoState(now: Date = new Date(), enabled?: string): NewYearPromoState {
  const end = Date.parse(NEW_YEAR_PROMO_END_AT);
  const active = isNewYearPromoActive(now, enabled);
  return {
    active,
    startAt: NEW_YEAR_PROMO_START_AT,
    endAt: NEW_YEAR_PROMO_END_AT,
    planCode: NEW_YEAR_PROMO_PLAN_CODE,
    remainingDays: active ? Math.ceil((end - now.getTime()) / 86400000) : 0
  };
}
