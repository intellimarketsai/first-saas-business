# Part 16 — Customer onboarding, store setup and go-live

## Customer journey

1. Create a Supabase Auth account, verify email and sign in.
2. Create a business and its first store. The existing provisioning transaction creates the owner membership and expired Starter subscription.
3. Open Subscription & Billing. The owner can start the one-time Growth trial or choose a paid plan. Business operations remain subscription-gated.
4. Complete the Store Setup workspace. New owners are redirected there after first business creation.
5. Configure business identity, store address, product catalogue, opening stock, suppliers, customers, team access, finance review and POS hardware.
6. Complete a test checkout and receipt check, then use the readiness summary before live operations.

## Implemented in this change

- Business profile fields: business type, legal name, phone, email and GSTIN, with server-side validation and audit records.
- GET /setup/readiness: returns business/store details, live catalogue/stock/supplier/customer/team/hardware counts, required setup completion and progress percentage.
- PUT /business-profile: owner/admin-only profile update.
- PUT /setup/steps/:stepKey: owner/admin-only, allow-listed, bounded setup acknowledgement metadata; rejects nested data and large payloads.
- New business_setup_progress table, with business-scoped unique step keys and audit events.
- New /setup UI with progress, business profile editor, workflow links and go-live safety checklist.
- Newly created business owners are routed to /setup.
- Store Setup is available from workspace navigation.
- Existing product CSV import/export, inventory opening movements, store management, suppliers, customers, team, finance, and hardware modules are reused rather than duplicated.

## Readiness rules

Required checks:
- Business type/profile is set.
- First store exists.
- At least one active product exists.
- At least one opening or purchase-receipt stock movement exists.
- Owner records that a POS test bill/receipt check was completed.

Optional checks:
- Suppliers, customers, additional team members, finance review and registered hardware.

The POS test and finance review are owner attestations, not machine-verified accounting or hardware certification. The checklist is a guided readiness aid, not a guarantee of statutory compliance or device compatibility.

## Subscription boundary

/setup/* and /business-profile remain reachable for expired businesses so an owner can inspect onboarding and correct the business profile. Product, inventory, purchasing, POS and other operational APIs remain subscription-gated. The owner must start the eligible trial or complete paid activation before doing operational setup.

## Remaining work before a production customer rollout

- A true multi-file import centre with preview, row-level corrections, duplicate resolution, import job history and rollback.
- A dedicated opening-balance workflow with reconciled cash/bank/capital/AP balances and validation.
- Guided store-address/tax/receipt settings integrated with store and POS configuration screens.
- Objective POS smoke-test instrumentation rather than an owner acknowledgement.
- End-to-end browser tests with realistic business setup data and role/plan combinations.
- Production support and assisted data migration runbook.
