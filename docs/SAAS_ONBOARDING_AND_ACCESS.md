# SaaS onboarding and access model

This document describes the implemented browser-first account journey and the remaining production configuration requirements. Supabase Auth owns credentials, verification, password recovery and sessions; Turso owns business workspaces and memberships.

## Customer journey

1. **Create account** — a person signs up with a display name and password, receives a Supabase verification email, and completes the PKCE/hash callback. A resend-verification path is available.
2. **Sign in / recover access** — password sign-in, forgot-password email and password-reset completion run through Supabase. Verified sessions are required for protected API access.
3. **Create business** — a verified account with no existing membership enters onboarding and creates the business and first store.
4. **Create owner membership** — business, first store, owner membership and audit event succeed or fail in one database transaction.
5. **Configure operations** — add products, tax settings, counters and supported hardware.
6. **Invite team** — an owner/admin can send a Supabase invitation email, assign a role and store scope; the pending membership activates only after the invitee verifies and signs in. Existing verified accounts can be added directly.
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

## Implemented account flows\n\n- Signup with display name, password confirmation and minimum 12-character client-side policy.\n- Supabase email verification and callback handling.\n- Resend verification email.\n- Password sign-in, forgot-password and recovery-password update.\n- Authenticated route gate and protected API access; unverified sessions are blocked.\n- Post-auth routing to an existing workspace or first-time onboarding.\n- Business creation provisions the first store and owner membership atomically.\n- Browser workspace selection is namespaced to the authenticated user to prevent stale cross-account context.\n- Server-side team invitation email via Supabase Admin API; pending membership is activated on verified sign-in.\n\n## Acceptance criteria before calling onboarding production-ready

- Configure Supabase Auth site URL, allowed redirect URLs (`/auth/callback` and `/reset-password`), SMTP/email templates, password policy and rate limits for the deployed domains.\n- Store `SUPABASE_SERVICE_ROLE_KEY` only in the API secret store to enable team invitation email; never expose it to the browser.\n- Email/account verification and secure session lifecycle work.
- Business creation and owner membership are atomic.
- A user can belong to multiple businesses without cross-tenant access.
- Store access is checked server-side.
- Roles are enforced on every protected API operation.
- Subscription entitlements are verified server-side.
- Automated tests prove that one business cannot access another business's records through IDs, lists, search, exports or nested resources.
- Audit events exist for membership, role, billing and other sensitive changes.
- Rate limiting, abuse controls, recovery flows, backups and operational monitoring are in place.