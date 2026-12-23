# Team Membership and Store Access

**Status:** Basic assignment and removal implemented for users who already have verified accounts.

## Onboarding contract
1. Employee creates their own Supabase email/password account.
2. Employee verifies their email and signs in once, causing the verified identity to sync to the application database.
3. A business administrator adds the employee by their verified email.
4. Administrator selects a role and either all-store or selected-store access.

No Supabase service-role credential is used by the application API for this workflow. No invitation email is sent by the current implementation.

## Roles and access
- Owner role is created only during business provisioning and cannot be assigned or removed through the team screen.
- Assignable roles: administrator, manager, cashier and inventory staff.
- Membership status is deactivated using a soft removal; historical membership and audit records remain.
- Selected-store assignments are validated against the owning business.
- The API resolves active membership, role permissions and store access on each business request.

## Explicit exclusions
- No invite token, invitation email or employee acceptance flow.
- No role editing, suspension/reactivation UI or employee profile editing.
- No employee shift clock-in/out, till assignment or shift handover.
- No time tracking, payroll or attendance.
- No granular per-action approval workflow.

A team member must never gain access merely because their email matches an existing user. The business membership and store assignment are the authorization boundary.
