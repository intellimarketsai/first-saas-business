# Part 18 — Public Website and Legal Publication Checklist

This checklist accompanies the public Pricing, About Us, Contact Us, Privacy Policy, Terms & Conditions and Refund & Cancellation Policy pages.

## Public routes
- / — public product overview and sign-in entry.
- /pricing — approved Starter, Growth and Scale pricing and activation disclosures.
- /about — product purpose and company information.
- /contact — verified support and legal contact channels.
- /privacy-policy — data categories, purposes, processors, retention and rights.
- /terms-and-conditions — account, subscription, use, retailer responsibilities and service boundaries.
- /refund-cancellation-policy — subscription-only cancellation/refund terms, separate from retailer shopper refunds.

## Configuration required before launch

Set these public frontend environment variables only after verifying the information:
- NEXT_PUBLIC_LEGAL_ENTITY
- NEXT_PUBLIC_BUSINESS_ADDRESS
- NEXT_PUBLIC_SUPPORT_EMAIL
- NEXT_PUBLIC_SUPPORT_PHONE

These values are public by design. Never place secrets, payment credentials, personal mobile numbers without approval, or internal support tooling credentials in NEXT_PUBLIC variables.

## Legal and commercial approval gates

The current page copy is a product implementation draft, not a substitute for legal advice. Before accepting paid customers, the operator must:
1. Confirm the legal entity name, constitution, registered/business address, jurisdiction and authorised notice recipient.
2. Have qualified Indian counsel review the Privacy Policy against applicable Indian data protection law/rules, IT law, consumer protection/e-commerce requirements where applicable, and the actual data flows and processor contracts.
3. Identify whether the retailer and AI-BOS act as independent data fiduciaries/controllers or business/data processor for each data category; document instructions, security, breach handling, subprocessors, retention, deletion and data-subject request handling.
4. Publish actual hosting, authentication, database, analytics, communication and payment subprocessors, their processing locations and cross-border transfer details where applicable.
5. Finalise Terms clauses on liability, indemnity, dispute venue, governing law, service levels, data export, termination and acceptable use.
6. Finalise refund eligibility, cancellation timing, renewal disclosures, failed-payment handling, refund channel and realistic processing expectations against the live Razorpay subscription configuration.
7. Confirm GST treatment, invoice issuer, tax display, subscription pricing and whether any statutory disclosures apply to the actual business model.
8. Confirm support email/phone, operating hours, grievance contact/officer if required, escalation and response targets.
9. Verify pricing on the public page against the live plan catalogue and the current activation/payment behaviour. Do not claim automatic billing, refunds or instant activation unless those paths are live and tested.
10. Add effective date/versioning and a process to notify customers of material policy changes.

## Payment-flow disclosure

The pages distinguish:
- AI-BOS subscription fees paid to the AI-BOS operator; and
- retail sale proceeds collected by a retailer using its own cash/merchant/bank arrangements.

For the Day-1 retailer payment workflow, the application only records Cash or Static QR/manual payment mode, with optional UTR/reference. Static QR/manual recording is not a verified payment-provider callback. The retailer/cashier remains responsible for independently confirming the payment before marking the sale paid. Dynamic QR and merchant API integrations remain a later phase.

## Pre-launch release checks
- [ ] All public routes render without authentication.
- [ ] Header/footer links work on desktop and mobile.
- [ ] Prices and trial language match the plan catalogue.
- [ ] Contact/legal environment variables are set to verified values.
- [ ] No placeholder or "to be configured" copy remains on production pages.
- [ ] Privacy, Terms and Refund/Cancellation pages have legal approval.
- [ ] Public pages are linked from signup, billing and checkout where appropriate.
- [ ] Effective date and policy version are recorded.
