import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("billing reactivation action and auth brand contrast remain present", async () => {
 const billing = await readFile(new URL("../../web/src/app/billing/page.tsx", import.meta.url), "utf8");
 const css = await readFile(new URL("../../web/src/app/globals.css", import.meta.url), "utf8");
 assert.match(billing, /Subscribe to Starter/);
 assert.match(billing, /\["expired","inactive","pending","cancelled","canceled"\]/);
 assert.match(billing, /No active subscription yet\. Choose a plan to activate your workspace\./);
 assert.match(css, /\.auth-brand-panel \.app-brand\s*\{\s*color:\s*#fff\s*\}/);
});
