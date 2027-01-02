import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import {
  assertPermission, BusinessAccessDeniedError, createBusinessWorkspace,
  listAccessibleStores, listBusinessesForUser, resolveBusinessContext, syncSupabaseIdentity
} from "../dist/modules/business/business.service.js";
import { eq } from "drizzle-orm";
import { businesses, users } from "../dist/db/schema.js";
import { normalizeReferralCode } from "../dist/modules/business/business.service.js";

test("business provisioning is atomic and context is scoped to verified Supabase identity", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const ownerId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: ownerId, email: `owner-${suffix}@example.test`,
      displayName: "Verified Owner", emailVerifiedAt: new Date()
    });

    const strangerId = randomUUID();
    await db.insert(users).values({
      id: strangerId, email: `stranger-${suffix}@example.test`,
      displayName: "Unverified Stranger"
    });

    const created = await createBusinessWorkspace(db, {
      ownerUserId: ownerId, businessName: "Northstar Demo Mart",
      storeName: "Main Store", storeCode: `M-${suffix.slice(0, 6)}`
    });
    assert.equal(created.business.name, "Northstar Demo Mart");
    assert.equal(created.store.businessId, created.business.id);
    assert.equal(created.membership.userId, ownerId);
    assert.equal(created.membership.status, "active");
    assert.equal((await listBusinessesForUser(db, ownerId)).length, 1);
    assert.equal((await listAccessibleStores(db, {
      userId: ownerId, businessId: created.business.id
    })).length, 1);

    const context = await resolveBusinessContext(db, {
      userId: ownerId, businessId: created.business.id, storeId: created.store.id
    });
    assert.equal(context.roleKey, "owner");
    assertPermission(context, "billing.manage");

    assert.equal((await listBusinessesForUser(db, strangerId)).length, 0);
    await assert.rejects(resolveBusinessContext(db, {
      userId: strangerId, businessId: created.business.id
    }), (error) => error instanceof BusinessAccessDeniedError);
    await assert.rejects(listAccessibleStores(db, {
      userId: strangerId, businessId: created.business.id
    }), (error) => error instanceof BusinessAccessDeniedError);

    await assert.rejects(createBusinessWorkspace(db, {
      ownerUserId: strangerId, businessName: "Should Not Exist",
      storeName: "No Store", storeCode: "NONE"
    }), /active, email-verified account is required/);
    await db.update(users).set({ isActive: false }).where(eq(users.id, ownerId));
    assert.equal((await listBusinessesForUser(db, ownerId)).length, 0,
      "inactive users must not receive business metadata");

  } finally {
    await close();
  }
});

test("business referral attribution is optional and normalized before persistence", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const ownerId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: ownerId, email: `referral-owner-${suffix}@example.test`,
      displayName: "Referral Owner", emailVerifiedAt: new Date()
    });
    const common = {
      ownerUserId: ownerId, businessName: "Referral Test Store",
      storeName: "Main Store", storeCode: `R-${suffix.slice(0, 6)}`
    };
    const withoutReferral = await createBusinessWorkspace(db, common);
    assert.equal(withoutReferral.business.referralCode, null);

    const withReferral = await createBusinessWorkspace(db, {
      ...common, businessName: "Partner Referred Store", storeCode: `P-${suffix.slice(0, 6)}`,
      referralCode: "  knb-rahul  "
    });
    assert.equal(withReferral.business.referralCode, "KNB-RAHUL");
    assert.equal(normalizeReferralCode("  kNb_rahul!@#  "), "KNB_RAHUL");
    assert.equal(normalizeReferralCode("   "), null);
    assert.equal(normalizeReferralCode("abcdefghijklmnopqrstuvwxyz123456789"), "ABCDEFGHIJKLMNOPQRSTUVWXYZ123456");
    const rows = await db.select({ referralCode: businesses.referralCode }).from(businesses)
      .where(eq(businesses.id, withReferral.business.id));
    assert.equal(rows[0].referralCode, "KNB-RAHUL");
  } finally {
    await close();
  }
});
