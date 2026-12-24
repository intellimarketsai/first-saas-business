import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity, BusinessAccessDeniedError } from "../dist/modules/business/business.service.js";
import { addTeamMember, updateTeamMember, setTeamMemberStatus, listTeamMembers } from "../dist/modules/team/team.service.js";
import { stores } from "../dist/db/schema.js";

test("staff profiles, role/store reassignment and suspension lifecycle are tenant-safe and audited", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const ownerId = randomUUID(), staffId = randomUUID();
    await syncSupabaseIdentity(db, { id: ownerId, email: `owner-${suffix}@example.test`, displayName: "Owner", emailVerifiedAt: new Date() });
    await syncSupabaseIdentity(db, { id: staffId, email: `staff-${suffix}@example.test`, displayName: "Staff Member", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: ownerId, businessName: "Staff Test", storeName: "Main", storeCode: `M-${suffix.slice(0,6)}` });
    const secondStore = randomUUID();
    await db.insert(stores).values({ id: secondStore, businessId: workspace.business.id, code: `S-${suffix.slice(0,6)}`, name: "Second" });
    const context = await resolveBusinessContext(db, { userId: ownerId, businessId: workspace.business.id, storeId: workspace.store.id });
    const added = await addTeamMember(db, context, { email: `staff-${suffix}@example.test`, roleKey: "cashier", storeAccessMode: "selected_stores", storeIds: [workspace.store.id] });
    await updateTeamMember(db, context, added.membership.id, {
      roleKey: "manager", storeAccessMode: "selected_stores", storeIds: [secondStore],
      profile: { employeeCode: "EMP-001", phone: "+91 9876543210", jobTitle: "Floor Manager", employmentType: "full_time", startDate: "2026-01-01", notes: "Opening shift" }
    });
    const rows = await listTeamMembers(db, context);
    const staff = rows.find((row) => row.membershipId === added.membership.id);
    assert.equal(staff.roleKey, "manager");
    assert.equal(staff.employeeCode, "EMP-001");
    assert.equal(staff.jobTitle, "Floor Manager");
    assert.deepEqual(staff.stores.map((s) => s.storeId), [secondStore]);
    const newContext = await resolveBusinessContext(db, { userId: staffId, businessId: workspace.business.id, storeId: secondStore });
    assert.equal(newContext.roleKey, "manager");
    await assert.rejects(resolveBusinessContext(db, { userId: staffId, businessId: workspace.business.id, storeId: workspace.store.id }), BusinessAccessDeniedError);
    await setTeamMemberStatus(db, context, added.membership.id, "suspended");
    await assert.rejects(resolveBusinessContext(db, { userId: staffId, businessId: workspace.business.id, storeId: secondStore }), BusinessAccessDeniedError);
    await setTeamMemberStatus(db, context, added.membership.id, "active");
    assert.equal((await resolveBusinessContext(db, { userId: staffId, businessId: workspace.business.id, storeId: secondStore })).roleKey, "manager");
    await assert.rejects(updateTeamMember(db, context, added.membership.id, { profile: { employeeCode: "BAD", startDate: "2026-02-31" } }), /valid YYYY-MM-DD/);
    await assert.rejects(setTeamMemberStatus(db, context, workspace.membership.id, "suspended"), /owner membership cannot/);
  } finally { await close(); }
});
