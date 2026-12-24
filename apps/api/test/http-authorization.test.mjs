import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { buildApp } from "../dist/app.js";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { startSubscriptionTrial } from "../dist/modules/saas/subscription.service.js";
import { memberships, roles } from "../dist/db/schema.js";

test("HTTP routes enforce authentication, tenant/store boundaries and role permissions", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  const owner = {
    id: randomUUID(),
    email: `http-owner-${suffix}@example.test`,
    displayName: "HTTP Test Owner",
    emailVerifiedAt: new Date()
  };
  const outsider = {
    id: randomUUID(),
    email: `http-outsider-${suffix}@example.test`,
    displayName: "HTTP Test Outsider",
    emailVerifiedAt: new Date()
  };
  const unverified = {
    id: randomUUID(),
    email: `http-unverified-${suffix}@example.test`,
    displayName: "Unverified User",
    emailVerifiedAt: null
  };

  try {
    await syncSupabaseIdentity(db, owner);
    await syncSupabaseIdentity(db, outsider);
    const ownerWorkspace = await createBusinessWorkspace(db, {
      ownerUserId: owner.id,
      businessName: "HTTP Owner Business",
      storeName: "Owner Store",
      storeCode: `HO-${suffix.slice(0, 6)}`
    });
    const outsiderWorkspace = await createBusinessWorkspace(db, {
      ownerUserId: outsider.id,
      businessName: "HTTP Outsider Business",
      storeName: "Outsider Store",
      storeCode: `HX-${suffix.slice(0, 6)}`
    });
    // Business operations require an active subscription; use the one-time Growth trial
    // for this authorization fixture instead of relying on the old free Starter default.
    const ownerContext = await resolveBusinessContext(db, {
      userId: owner.id, businessId: ownerWorkspace.business.id
    });
    await startSubscriptionTrial(db, ownerContext);

    const cashierRole = (await db.select().from(roles).where(eq(roles.key, "cashier")))[0];
    await db.update(memberships)
      .set({ roleId: cashierRole.id })
      .where(eq(memberships.id, ownerWorkspace.membership.id));

    const identities = new Map([
      ["owner-token", owner],
      ["outsider-token", outsider],
      ["unverified-token", unverified]
    ]);
    let databaseCreations = 0;
    let databaseCloses = 0;
    const app = buildApp({
      createDatabase: () => { databaseCreations += 1; return { db, close: async () => { databaseCloses += 1; } }; },
      verifyAccessToken: async (token) => identities.get(token) ?? null
    });

    try {
      const health = await app.inject({ method: "GET", url: "/health" });
    assert.equal(health.statusCode, 200);
    const ready = await app.inject({ method: "GET", url: "/ready" });
    assert.equal(ready.statusCode, 200);

    const missingToken = await app.inject({ method: "GET", url: "/products" });
      assert.equal(missingToken.statusCode, 401);
      const protectedBusinessListing = await app.inject({ method: "GET", url: "/businesses" });
      assert.equal(protectedBusinessListing.statusCode, 401);
      const protectedInvitation = await app.inject({ method: "POST", url: "/team/invitations", payload: { email: "new-employee@example.test", roleKey: "cashier", storeAccessMode: "all_stores" } });
      assert.equal(protectedInvitation.statusCode, 401);

      const invalidToken = await app.inject({
        method: "GET", url: "/products",
        headers: { authorization: "Bearer invalid-token" }
      });
      assert.equal(invalidToken.statusCode, 401);

      const unverifiedResponse = await app.inject({
        method: "GET", url: "/products",
        headers: {
          authorization: "Bearer unverified-token",
          "x-business-id": ownerWorkspace.business.id
        }
      });
      assert.equal(unverifiedResponse.statusCode, 403);

      const missingBusiness = await app.inject({
        method: "GET", url: "/products",
        headers: { authorization: "Bearer owner-token" }
      });
      assert.equal(missingBusiness.statusCode, 400);

      const crossTenant = await app.inject({
        method: "GET", url: "/products",
        headers: {
          authorization: "Bearer owner-token",
          "x-business-id": outsiderWorkspace.business.id
        }
      });
      assert.equal(crossTenant.statusCode, 403);

      const foreignStore = await app.inject({
        method: "GET", url: "/products",
        headers: {
          authorization: "Bearer owner-token",
          "x-business-id": ownerWorkspace.business.id,
          "x-store-id": outsiderWorkspace.store.id
        }
      });
      assert.equal(foreignStore.statusCode, 403);

      const allowedRead = await app.inject({
        method: "GET", url: "/products",
        headers: {
          authorization: "Bearer owner-token",
          "x-business-id": ownerWorkspace.business.id
        }
      });
      assert.equal(allowedRead.statusCode, 200);
      assert.deepEqual(allowedRead.json(), { products: [] });
      assert.equal(allowedRead.headers["cache-control"], "no-store");
      assert.equal(allowedRead.headers["x-content-type-options"], "nosniff");
      assert.equal(allowedRead.headers["x-frame-options"], "DENY");
      assert.equal(allowedRead.headers["referrer-policy"], "no-referrer");
      assert.equal(allowedRead.headers["permissions-policy"], "camera=(), microphone=(), geolocation=()");
      assert.equal(allowedRead.headers["x-permitted-cross-domain-policies"], "none");
      assert.equal(allowedRead.headers["cross-origin-resource-policy"], "same-site");
      assert.ok(allowedRead.headers["x-request-id"]);

      const deniedWrite = await app.inject({
        method: "POST", url: "/products",
        headers: {
          authorization: "Bearer owner-token",
          "content-type": "application/json",
          "x-business-id": ownerWorkspace.business.id
        },
        payload: {
          sku: `SKU-${suffix.slice(0, 8)}`,
          name: "Permission Test Product",
          baseUnit: "each",
          sellingPriceMinor: 100
        }
      });
      assert.equal(deniedWrite.statusCode, 403);

      const deniedVoid = await app.inject({
        method: "POST", url: "/sales/" + randomUUID() + "/void",
        headers: {
          authorization: "Bearer owner-token",
          "content-type": "application/json",
          "x-business-id": ownerWorkspace.business.id,
          "x-store-id": ownerWorkspace.store.id
        },
        payload: {
          idempotencyKey: "void-" + suffix,
          refunds: [{ method: "cash", amountMinor: 100 }]
        }
      });
      assert.equal(deniedVoid.statusCode, 403);
      assert.equal(databaseCreations, 1);
    } finally {
      await app.close();
      assert.equal(databaseCloses, 1);
    }
  } finally {
    await close();
  }
});


test("API applies bounded per-process request limits and emits retry headers", async () => {
  const app = buildApp();
  try {
    for (let index = 0; index < 300; index += 1) {
      const response = await app.inject({ method: "GET", url: "/health" });
      assert.equal(response.statusCode, 200);
    }
    const limited = await app.inject({ method: "GET", url: "/health" });
    assert.equal(limited.statusCode, 429);
    assert.equal(limited.headers["ratelimit-limit"], "300");
    assert.equal(limited.headers["ratelimit-remaining"], "0");
    assert.ok(Number(limited.headers["retry-after"]) >= 1);
  } finally {
    await app.close();
  }
});

test("CORS only grants the configured local development origin", async () => {
  const app = buildApp();
  try {
    const allowed = await app.inject({
      method: "OPTIONS", url: "/health",
      headers: { origin: "http://localhost:3000", "access-control-request-method": "GET" }
    });
    assert.equal(allowed.headers["access-control-allow-origin"], "http://localhost:3000");
    const denied = await app.inject({
      method: "OPTIONS", url: "/health",
      headers: { origin: "https://untrusted.example", "access-control-request-method": "GET" }
    });
    assert.equal(denied.headers["access-control-allow-origin"], undefined);
  } finally {
    await app.close();
  }
});


test("production responses include HSTS", async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const productionApp = buildApp();
  try {
    await productionApp.ready();
    const response = await productionApp.inject({ method: "GET", url: "/health" });
    assert.equal(response.headers["strict-transport-security"], "max-age=31536000; includeSubDomains");
  } finally {
    await productionApp.close();
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});
