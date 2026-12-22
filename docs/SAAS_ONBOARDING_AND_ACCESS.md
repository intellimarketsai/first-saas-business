# SaaS onboarding and access model

This document describes the intended browser-first customer journey. It is a product and engineering contract, not a claim that signup, authentication, billing or provisioning are already implemented.

## Customer journey

1. **Create account** — a person signs up and verifies their email.
2. **Create business** — the person enters the legal/display name and basic business details.
3. **Create owner membership** — business creation and the initial owner membership succeed or fail together.
4. **Set up stores** — the owner creates the first store and can add branches later.
5. **Configure operations** — add products, tax settings, counters and supported hardware.
6. **Invite team** — invite employees and assign role plus permitted store scope.
7. **Choose/activate subscription** — subscription status is verified and stored server-side against the business.
8. **Use the workspace** — the user signs in from a browser and selects only a business they are an active member of.

## Core domain concepts

| Concept | Purpose |
|---|---|
| User | A human login identity |
| Business | The tenant/customer workspace |
| Membership | Connects a user to a business and carries business-level role/status |
| Store | A physical branch inside one business |
| Store access | Restricts a member to all or selected stores |
| Role/permission | Defines allowed operations; UI visibility is not authorization |
| Subscription | Commercial entitlement attached to a business |
| Audit event | Records sensitive actions with actor and business context |

A user can belong to multiple businesses. Membership in one business grants no access to another. A business can have many stores. Stores do not represent independent tenants.

## API authorization contract

For every protected request:

1. Validate the session/token and resolve the user.
2. Resolve the active business from a server-validated membership context.
3. Verify the membership is active.
4. Verify the requested action is permitted for the user's role.
5. If a store is involved, verify it belongs to the active business and is within the user's store scope.
6. Execute a tenant-scoped data operation.
7. Record an audit event for sensitive mutations.

Never accept a browser-supplied business_id or store_id as proof of authorization. It may identify a requested resource, but the server must independently prove the user's access to it.

## Initial role direction

- **Owner:** business-wide administration, billing and ownership-sensitive settings.
- **Business admin:** operational administration within explicitly granted permissions.
- **Manager:** assigned-store operational management and approvals.
- **Cashier:** POS operations and only the customer/product data needed for those operations.
- **Inventory/purchasing staff:** relevant stock, supplier and purchase workflows.

These are starting role templates. The permission model should be explicit and extensible; avoid scattering role-name checks throughout route handlers.

## Browser and hardware boundary

The initial product is browser-first. Standard USB/HID barcode scanners that behave as keyboards may work without a special integration. Printing through the operating system's print dialog is a basic fallback. Receipt-printer commands, cash-drawer kicks, device status and robust offline operation may require a local bridge or desktop application. Support must be established through a tested device matrix, not assumed.

## Acceptance criteria before calling onboarding production-ready

- Email/account verification and secure session lifecycle work.
- Business creation and owner membership are atomic.
- A user can belong to multiple businesses without cross-tenant access.
- Store access is checked server-side.
- Roles are enforced on every protected API operation.
- Subscription entitlements are verified server-side.
- Automated tests prove that one business cannot access another business's records through IDs, lists, search, exports or nested resources.
- Audit events exist for membership, role, billing and other sensitive changes.
- Rate limiting, abuse controls, recovery flows, backups and operational monitoring are in place.