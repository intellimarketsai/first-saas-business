# Part 17 — Razorpay subscription checkout and recurring billing

## Implemented server flow

- Authenticated business owners/admins can POST to /saas/checkout with a plan code. The server selects the configured Razorpay Plan ID; browser-supplied provider IDs are never trusted.
- API creates a Razorpay Subscription and returns the hosted authorisation URL, public key ID, mode and provider subscription ID. The browser redirects to Razorpay-hosted authorisation. Card/UPI/eMandate credentials remain with Razorpay.
- Growth trial subscriptions use a future start_at equal to the existing one-time 14-day trial end. Mandate authorisation does not activate paid access.
- The API keeps the exact raw JSON request bytes, verifies X-Razorpay-Signature using HMAC-SHA256 and constant-time comparison, and requires X-Razorpay-Event-Id.
- Provider event IDs are persisted with a unique provider/event constraint. Duplicate deliveries are acknowledged without repeating payment, invoice or entitlement writes.
- subscription.charged is the only event that activates paid entitlement. The handler records a payment receipt/invoice row, maps the provider plan to the local plan and sets the billing period in one transaction.
- subscription.pending and subscription.halted move a non-trialing subscription into past_due with a three-day application grace window. A trial with an authenticated mandate can continue into that bounded window while the first scheduled debit is attempted.
- subscription.cancelled and subscription.completed stop the local subscription. The owner cancellation action is sent to Razorpay: active subscriptions are cancelled at cycle end; an unstarted/trial mandate is cancelled immediately while the local trial access remains until its end.
- Starter first successful annual charge receives 13 months of local access. Subsequent annual periods follow the provider's billing period.
- New server-only configuration includes API credentials, webhook secret and per-mode plan IDs.

## Required API environment

- RAZORPAY_MODE=test or live
- RAZORPAY_KEY_ID
- RAZORPAY_KEY_SECRET
- RAZORPAY_WEBHOOK_SECRET
- RAZORPAY_PLAN_STARTER
- RAZORPAY_PLAN_GROWTH
- RAZORPAY_PLAN_SCALE

Create the three Razorpay Plans separately in the matching Test or Live account and place their IDs in the API host's secret manager. Never expose the key secret, webhook secret or plan IDs in browser variables. Do not use live credentials in staging.

## Merchant actions

The account owner must complete Razorpay merchant KYC, bank-account verification and subscription/payment-method enablement in the Razorpay Dashboard. Cards, UPI AutoPay and eMandate are subject to account approval, supported-bank/app coverage, mandate limits and regulatory requirements. Test Mode does not move real money.

Configure the webhook URL as https://YOUR_API_HOST/webhooks/razorpay and subscribe to the subscription events used by this integration, including authenticated, activated, charged, pending, halted, cancelled and completed. Use the exact same webhook secret configured on the API.

## Commercial rules preserved

- Starter: ₹5,988 paid upfront for 12 paid months, with 13 months of first-period access.
- Growth: ₹1,499/month and the existing one-time 14-day Growth trial.
- Scale: ₹3,999/month. No Scale trial is added by this change because the existing application trial policy is Growth-only.
- Active paid plan changes are deliberately not automated in this phase; they require a separate scheduled plan-change flow.

## Important boundaries — not production billing certification

- Local invoice rows currently act as payment records/receipts. They do not calculate GST or constitute a legally compliant tax invoice. Seller GST registration, SAC classification, place-of-supply rules, invoice numbering, credit notes and tax validation still need an approved accounting/tax design.
- Settlement reconciliation is not implemented. A customer charge is not proof that Razorpay has settled the net amount into the merchant bank account. Settlement IDs, gross/net/fee/refund/dispute matching and bank reconciliation remain a separate feature.
- Automated dunning emails/SMS, customer payment-method update links, operator billing console, refund/dispute processing and manual event replay tooling remain outstanding.
- A webhook event is durable only after its processing transaction commits. Failures return a non-2xx response so Razorpay can retry; operational alerting and a dead-letter/replay console are still needed.
- Test Mode end-to-end certification has not been run from a configured merchant account. No live keys, real plan IDs or merchant KYC have been supplied.
- Do not enable live billing until test-mode authorisation, first charge, renewal, duplicate/out-of-order events, failed debit, grace expiry, cancellation, refund, settlement and recovery cases pass in the actual Razorpay account.

## Official references

- https://razorpay.com/docs/payments/subscriptions/
- https://razorpay.com/docs/payments/subscriptions/integration-guide/
- https://razorpay.com/docs/webhooks/subscriptions/
- https://razorpay.com/docs/webhooks/
- https://razorpay.com/docs/payments/subscriptions/supported-banks-apps/
