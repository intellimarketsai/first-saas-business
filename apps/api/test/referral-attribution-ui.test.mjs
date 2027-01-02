import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("signup captures and forwards optional referral attribution", async () => {
  const signup = await readFile(new URL("../../web/src/app/signup/page.tsx", import.meta.url), "utf8");
  const onboarding = await readFile(new URL("../../web/src/app/onboarding/page.tsx", import.meta.url), "utf8");
  const capture = await readFile(new URL("../../web/src/components/referral-attribution.tsx", import.meta.url), "utf8");
  const layout = await readFile(new URL("../../web/src/app/layout.tsx", import.meta.url), "utf8");
  assert.match(signup, /Partner \/ Referral Code \(optional\)/);
  assert.match(signup, /new URLSearchParams\(window\.location\.search\)\.get\("ref"\)/);
  assert.match(signup, /referral_code: referralCode \|\| null/);
  assert.match(signup, /window\.sessionStorage\.setItem\("kinbu_referral_code"/);
  assert.match(capture, /params\.has\("ref"\)/);
  assert.match(capture, /window\.sessionStorage\.setItem\("kinbu_referral_code"/);
  assert.match(layout, /ReferralAttributionCapture/);
  assert.match(onboarding, /referral_code: referralCode/);
});
