import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createCustomer, updateCustomer, CustomerConflictError, getCustomer, listCustomers } from "../dist/modules/customers/customer.service.js";

test("customer records are tenant-scoped and idempotent", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userA = randomUUID();
    const userB = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userA, email: `customer-a-${suffix}@example.test`,
      displayName: "Owner A", emailVerifiedAt: new Date()
    });
    await syncSupabaseIdentity(db, {
      id: userB, email: `customer-b-${suffix}@example.test`,
      displayName: "Owner B", emailVerifiedAt: new Date()
    });
    const businessA = await createBusinessWorkspace(db, {
      ownerUserId: userA, businessName: "Customer A Mart", storeName: "Main", storeCode: `A-${suffix.slice(0,5)}`
    });
    const businessB = await createBusinessWorkspace(db, {
      ownerUserId: userB, businessName: "Customer B Mart", storeName: "Main", storeCode: `B-${suffix.slice(0,5)}`
    });
    const contextA = await resolveBusinessContext(db, {
      userId: userA, businessId: businessA.business.id, storeId: businessA.store.id
    });
    const contextB = await resolveBusinessContext(db, {
      userId: userB, businessId: businessB.business.id, storeId: businessB.store.id
    });
    const input = {
      name: "Retail Customer", phone: "+91 9000000000",
      idempotencyKey: `customer-create-${suffix}`
    };
    const created = await createCustomer(db, contextA, input);
    assert.equal((await createCustomer(db, contextA, input)).replayed, true);
    await assert.rejects(createCustomer(db, contextA, { ...input, name: "Different Customer" }), CustomerConflictError);
    assert.equal((await listCustomers(db, contextA)).length, 1);
    assert.equal((await listCustomers(db, contextB)).length, 0);
    assert.equal(await getCustomer(db, contextB, created.customer.id), null);
  } finally {
    await close();
  }
});


test("customer profiles can be edited, archived and reactivated without deleting purchase history", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `customer-profile-${suffix}@example.test`,
      displayName: "Profile Owner", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Profile Mart", storeName: "Main", storeCode: `P-${suffix.slice(0,5)}`
    });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    const created = await createCustomer(db, context, {
      name: "Original Name", phone: "9000000000", idempotencyKey: `profile-${suffix}`
    });
    const updated = await updateCustomer(db, context, created.customer.id, {
      name: "Updated Name", email: "UPDATED@example.test", notes: "Prefers morning visits"
    });
    assert.equal(updated.name, "Updated Name");
    assert.equal(updated.email, "updated@example.test");
    assert.equal(updated.notes, "Prefers morning visits");
    assert.equal((await getCustomer(db, context, created.customer.id)).metrics.orderCount, 0);

    await updateCustomer(db, context, created.customer.id, { isActive: false });
    assert.equal((await listCustomers(db, context)).length, 0);
    const archived = await listCustomers(db, context, undefined, { includeInactive: true });
    assert.equal(archived.length, 1);
    assert.equal(archived[0].isActive, false);
    assert.equal(await updateCustomer(db, context, randomUUID(), { name: "Missing" }), null);

    await updateCustomer(db, context, created.customer.id, { isActive: true });
    assert.equal((await listCustomers(db, context)).length, 1);
    assert.equal((await getCustomer(db, context, created.customer.id)).customer.isActive, true);
  } finally {
    await close();
  }
});
