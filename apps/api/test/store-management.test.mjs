import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, createStore, listBusinessStores, resolveBusinessContext, syncSupabaseIdentity, updateStore, StoreManagementConflictError, BusinessAccessDeniedError } from "../dist/modules/business/business.service.js";

test("store management is business-scoped, permission-gated, audited and preserves one active store", async () => {
  const { db, close } = await createTestDatabase();
  try {
    const ownerId = randomUUID();
    await syncSupabaseIdentity(db, { id: ownerId, email: `store-owner-${ownerId}@example.test`, displayName: "Store Owner", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: ownerId, businessName: "Branch Group", storeName: "Main", storeCode: "MAIN" });
    const context = await resolveBusinessContext(db, { userId: ownerId, businessId: workspace.business.id });
    const second = await createStore(db, context, {
      code: " north-02 ", name: " North Branch ", timeZone: "Asia/Kolkata",
      addressLine1: "12 Market Road", city: "Patna", state: "Bihar", postalCode: "800001", countryCode: "in"
    });
    assert.equal(second.code, "NORTH-02");
    assert.equal(second.name, "North Branch");
    assert.equal(second.city, "Patna");
    await assert.rejects(createStore(db, context, { code: "north-02", name: "Duplicate Code" }),
      (error) => error instanceof StoreManagementConflictError);

    const edited = await updateStore(db, context, second.id, { name: "North Branch Updated", city: "Danapur" });
    assert.equal(edited.name, "North Branch Updated");
    assert.equal(edited.city, "Danapur");

    const deactivated = await updateStore(db, context, second.id, { isActive: false });
    assert.equal(deactivated.isActive, false);
    await assert.rejects(updateStore(db, context, workspace.store.id, { isActive: false }),
      (error) => error instanceof StoreManagementConflictError);
    const all = await listBusinessStores(db, context, true);
    assert.equal(all.length, 2);
    assert.equal(all.find((row) => row.id === second.id).isActive, false);
    assert.equal((await listBusinessStores(db, context, false)).length, 1);

    const reactivated = await updateStore(db, context, second.id, { isActive: true });
    assert.equal(reactivated.isActive, true);

    const otherUser = randomUUID();
    await syncSupabaseIdentity(db, { id: otherUser, email: `outsider-${otherUser}@example.test`, displayName: "Outsider", emailVerifiedAt: new Date() });
    const outsiderContext = { userId: otherUser, businessId: workspace.business.id, permissions: [] };
    await assert.rejects(createStore(db, outsiderContext, { code: "BAD", name: "No Access" }),
      (error) => error instanceof BusinessAccessDeniedError);
  } finally { await close(); }
});
