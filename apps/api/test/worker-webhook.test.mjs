import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { app } from "../dist/worker.js";

const secret = "worker-webhook-test-secret-only";
const body = JSON.stringify({ event: "subscription.activated", payload: {} });
const signature = createHmac("sha256", secret).update(body).digest("hex");
const env = {
  WEB_ORIGINS: "http://localhost:3000",
  APP_ENV: "test",
  RAZORPAY_WEBHOOK_TEST_MODE: "true",
  RAZORPAY_WEBHOOK_TEST_SECRET: secret
};

test("Razorpay webhook verifies exact raw body in mock mode without bearer auth or DB writes", async () => {
  const response = await app.request("/webhooks/razorpay", {
    method: "POST",
    headers: { "content-type": "application/json", "x-razorpay-signature": signature, "x-razorpay-event-id": "evt_mock_1" },
    body
  }, env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true, verified: true, mock: true, eventId: "evt_mock_1" });
});

test("Razorpay webhook rejects a modified raw body", async () => {
  const response = await app.request("/webhooks/razorpay", {
    method: "POST",
    headers: { "content-type": "application/json", "x-razorpay-signature": signature, "x-razorpay-event-id": "evt_mock_2" },
    body: body + " "
  }, env);
  assert.equal(response.status, 400);
});

test("Razorpay webhook test mode is forbidden in production", async () => {
  const response = await app.request("/webhooks/razorpay", {
    method: "POST",
    headers: { "content-type": "application/json", "x-razorpay-signature": signature },
    body
  }, { ...env, APP_ENV: "production", RATE_LIMIT_MODE: "cloudflare", API_LIMITER: { limit: async () => ({ success: true }) } });
  assert.equal(response.status, 503);
});
