import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createCustomer, CustomerConflictError, getCustomer, listCustomers } from "../dist/modules/customers/customer.service.js";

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
