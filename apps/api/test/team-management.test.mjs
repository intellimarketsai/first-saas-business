import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import {
  BusinessAccessDeniedError, createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity
} from "../dist/modules/business/business.service.js";
import { addTeamMember, listTeamMembers, removeTeamMember } from "../dist/modules/team/team.service.js";
import { stores, users } from "../dist/db/schema.js";

test("team membership assigns verified users to selected stores and revokes access on removal", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const ownerId = randomUUID();
    const employeeId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: ownerId, email: `team-owner-${suffix}@example.test`,
      displayName: "Business Owner", emailVerifiedAt: new Date()
    });
    await syncSupabaseIdentity(db, {
      id: employeeId, email: `cashier-${suffix}@example.test`,
      displayName: "Store Cashier", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: ownerId, businessName: "Team Test Mart",
      storeName: "Main Store", storeCode: `T-${suffix.slice(0, 6)}`
    });
    const secondStoreId = randomUUID();
    await db.insert(stores).values({
      id: secondStoreId, businessId: workspace.business.id,
      code: `S-${suffix.slice(0, 6)}`, name: "Second Store"
    });
    const ownerContext = await resolveBusinessContext(db, {
      userId: ownerId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    const added = await addTeamMember(db, ownerContext, {
      email: `CASHIER-${suffix}@example.test`, roleKey: "cashier",
      storeAccessMode: "selected_stores", storeIds: [workspace.store.id]
    });
    assert.equal(added.user.id, employeeId);
    assert.equal(added.roleKey, "cashier");
    const employeeContext = await resolveBusinessContext(db, {
      userId: employeeId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    assert.equal(employeeContext.roleKey, "cashier");
    await assert.rejects(resolveBusinessContext(db, {
      userId: employeeId, businessId: workspace.business.id, storeId: secondStoreId
    }), BusinessAccessDeniedError);

    const members = await listTeamMembers(db, ownerContext);
    assert.equal(members.length, 2);
    const removed = await removeTeamMember(db, ownerContext, added.membership.id);
    assert.equal(removed.removed, true);
    await assert.rejects(resolveBusinessContext(db, {
      userId: employeeId, businessId: workspace.business.id, storeId: workspace.store.id
    }), BusinessAccessDeniedError);
    await assert.rejects(removeTeamMember(db, ownerContext, workspace.membership.id), /owner membership cannot be removed/);

    const unverifiedId = randomUUID();
    await db.insert(users).values({
      id: unverifiedId, email: `unverified-${suffix}@example.test`, displayName: "Unverified"
    });
    await assert.rejects(addTeamMember(db, ownerContext, {
      email: `unverified-${suffix}@example.test`, roleKey: "cashier",
      storeAccessMode: "all_stores"
    }), /must first create an account, verify their email and sign in once/);
  } finally {
    await close();
  }
});
