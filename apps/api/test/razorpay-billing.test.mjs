import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyRazorpayWebhookSignature } from "../dist/modules/saas/razorpay.service.js";

test("Razorpay webhook signature verifies the exact raw request bytes", () => {
  const secret = "unit-test-webhook-secret";
  const rawBody = Buffer.from('{"event":"subscription.charged","payload":{"payment":{"entity":{"id":"pay_123"}}}}', "utf8");
  const signature = createHmac("sha256", secret).update(rawBody).digest("hex");
  assert.equal(verifyRazorpayWebhookSignature(rawBody, signature, secret), true);
  assert.equal(verifyRazorpayWebhookSignature(Buffer.from(rawBody.toString("utf8") + " "), signature, secret), false);
  assert.equal(verifyRazorpayWebhookSignature(rawBody, "not-a-hex-signature", secret), false);
});

test("Razorpay webhook signature rejects empty and length-mismatched signatures", () => {
  const rawBody = Buffer.from('{"event":"subscription.activated"}', "utf8");
  assert.equal(verifyRazorpayWebhookSignature(rawBody, "", "secret"), false);
  assert.equal(verifyRazorpayWebhookSignature(rawBody, "00", "secret"), false);
});
