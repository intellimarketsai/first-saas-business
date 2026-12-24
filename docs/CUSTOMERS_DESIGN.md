# Customer Records — Initial CRM Contract

**Status:** Business-scoped customer directory and POS sale association implemented.

## Customer profile
- Customer records belong to one business and can be used across its stores.
- Fields: name, optional phone, optional email and optional internal notes.
- Email is normalized to lowercase; contact values are not used as tenant identifiers.
- Customers can be deactivated in the data model; a full update/deactivation UI is not yet available.
- Customer creation is idempotent and audited.
- A customer referenced by a sale cannot be hard-deleted.

## POS association
- A sale may optionally reference an active customer from the same business.
- Walk-in sales remain supported without a customer record.
- The server verifies customer ownership and active status before recording a sale.
- A database trigger rejects a sale/customer business mismatch.
- Customer purchase history is scoped to the owning business.

## Explicit exclusions
- No loyalty points, store credit or rewards liability.
- No marketing consent, campaigns or customer segmentation.
- No customer merge/deduplication workflow.
- No profile update/deactivation API or UI.
- No PII export, erasure request or retention policy workflow.
- No multi-business shared customer identity.

Treat these records as basic retail CRM profiles, not a complete customer data platform.
