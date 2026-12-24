# Razorpay recurring billing — integration and go-live runbook

## Commercial rules (do not change without an approved pricing decision)

- Starter: ₹5,988 upfront for 12 paid months; 13 months of access. This is an annual charge, not a monthly ₹499 debit.
- Growth: ₹1,499 per month; one-time 14-day trial.
- Scale: ₹3,999 per month; one-time 14-day trial.
- The Growth trial remains available once per business. Scale trial eligibility must be enforced once per business if offered as a trial.
- No plan is activated from a browser callback or a user-submitted payment ID. Only a verified provider event / server-side provider fetch may confirm payment.

## Provider capabilities and intended flow

Use Razorpay Subscriptions for fixed recurring schedules. Its documented supported recurring methods include cards, UPI AutoPay and eMandate, subject to merchant approval, bank/app support and current provider eligibility. The customer must explicitly choose and authorise a payment method in Razorpay Checkout; never collect or store raw card, CVV, UPI PIN, netbanking credentials or mandate secrets in this application.

1. Create/reuse Razorpay Plans for Growth (₹1,499 monthly), Scale (₹3,999 monthly), and Starter (₹5,988 yearly). Keep provider plan IDs in server-side configuration or a provider-plan mapping table; do not trust plan IDs sent by the browser.
2. After an authenticated owner selects a plan, create a Razorpay Subscription server-side and attach an opaque business/subscription reference in provider notes. Use the provider's future start date to schedule the first paid billing after a trial where the API supports the desired schedule. Validate exact trial/start-date semantics in Razorpay Test Mode before enabling it.
3. Return only the provider subscription ID and the Checkout data required by the browser. Razorpay Checkout collects payment method details and mandate consent.
4. Verify the Checkout signature server-side. Treat this as an initial verification signal only; reconcile subscription/payment state from Razorpay APIs and signed webhooks.
5. Configure a webhook endpoint with a high-entropy webhook secret. Verify `X-Razorpay-Signature` against the exact raw request body using HMAC-SHA256 and constant-time comparison before parsing or processing the payload.
6. Persist provider event IDs and enforce idempotency. Duplicate/replayed events must not duplicate invoices, payments, entitlements or audit records.
7. On verified successful charge, reconcile provider payment/subscription state, record the payment and invoice, and extend the local entitlement period in one database transaction. On failed/halted/cancelled events, update billing state and apply the configured retry/grace policy. Never grant paid access from `subscription.authenticated` alone unless the related first paid invoice/charge is also confirmed according to the provider event semantics.
8. Reconcile settlements separately. A successful customer payment is not the same as bank settlement. Display gross collected, provider fees, refunds, disputes and actual settlement references separately.

## Webhook events to subscribe to

At minimum evaluate and handle the current Razorpay subscription events for authentication, activation, successful charge, pending/halted, pause/resume, cancellation and completion, plus payment failure/refund events where applicable. Confirm exact event names and payload versions in the merchant dashboard and current official documentation before production. Persist unknown event types for investigation; acknowledge only after durable receipt or safe queueing.

## Required server environment

- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET`
- `RAZORPAY_MODE=test` for development/staging; switch to live only after approval and certification.
- `RAZORPAY_PLAN_STARTER`, `RAZORPAY_PLAN_GROWTH`, `RAZORPAY_PLAN_SCALE` — provider Plan IDs created in the matching Razorpay mode.

All three secrets are server-only. Never use `NEXT_PUBLIC_` prefixes, commit real values, log them, or return them to the browser. Configure them in the API host's secret manager.

## Merchant dashboard actions (account owner must perform)

1. Create/verify the Razorpay merchant account and complete business KYC.
2. Add and verify the business bank account for settlements.
3. Enable Subscriptions and the required payment methods (cards, UPI AutoPay and eMandate) if Razorpay approves them for the account.
4. Generate Test Mode API keys and configure a Test Mode webhook endpoint on the deployed API.
5. Test first authorisation, mandate approval, scheduled first debit, renewals, failed payments, duplicate/out-of-order webhooks, cancellation, refunds and settlement reconciliation.
6. After certification, request/enable Live Mode, generate Live API keys, configure a separate Live webhook secret and complete a controlled low-value live transaction.

Razorpay may require additional underwriting/approval for recurring payment methods. Availability, mandate limits, authentication amount, notifications, retries, settlement timing and fees are controlled by Razorpay and applicable RBI/NPCI rules; do not promise every method to every customer.

## Release gate

The repository now contains the server-side Razorpay subscription creation adapter, hosted checkout link flow, raw-body signature verification, event-ID idempotency, charge-to-entitlement processing, provider-side cancellation and bounded grace-period handling. See docs/RAZORPAY_RECURRING_BILLING_IMPLEMENTATION.md.

This is not yet production billing certification. Keep live billing disabled until an actual Razorpay Test Mode account has been configured and end-to-end tests pass. Tax-compliant invoices, settlement reconciliation, refunds/disputes, dunning notifications, operator replay tooling, active-plan upgrades/downgrades, monitoring/alerting and a production recovery runbook remain outstanding. Do not claim successful bank settlement from a successful customer charge.

## Official references

- https://razorpay.com/docs/payments/subscriptions/
- https://razorpay.com/docs/payments/subscriptions/integration-guide/
- https://razorpay.com/docs/webhooks/subscriptions/
- https://razorpay.com/docs/payments/subscriptions/supported-banks-apps/
