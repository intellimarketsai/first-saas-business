import assert from "node:assert/strict";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { test } from "node:test";
import {
  assertPermission,
  BusinessAccessDeniedError,
  createBusinessWorkspace,
  resolveBusinessContext
} from "../dist/modules/business/business.service.js";

const databaseUrl = process.env.DATABASE_URL;

test(
  "business provisioning is atomic and business context is membership-scoped",
  { skip: !databaseUrl },
  async () => {
    const pool = new Pool({ connectionString: databaseUrl });
    const db = drizzle({ client: pool });

    try {
      const ownerResult = await pool.query(
        "INSERT INTO users (email, password_hash, display_name, email_verified_at) VALUES ($1, $2, $3, now()) RETURNING id",
        ["provisioning-owner@example.test", "test-hash-not-for-production", "Verified Owner"]
      );
      const strangerResult = await pool.query(
        "INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3) RETURNING id",
        ["provisioning-stranger@example.test", "test-hash-not-for-production", "Stranger"]
      );

      const created = await createBusinessWorkspace(db, {
        ownerUserId: ownerResult.rows[0].id,
        businessName: "Northstar Demo Mart",
        storeName: "Main Store",
        storeCode: "MAIN"
      });

      assert.equal(created.business.name, "Northstar Demo Mart");
      assert.equal(created.store.businessId, created.business.id);
      assert.equal(created.membership.businessId, created.business.id);
      assert.equal(created.membership.userId, ownerResult.rows[0].id);
      assert.equal(created.membership.status, "active");
      assert.equal(created.membership.storeAccessMode, "all_stores");

      const context = await resolveBusinessContext(db, {
        userId: ownerResult.rows[0].id,
        businessId: created.business.id,
        storeId: created.store.id
      });

      assert.equal(context.businessId, created.business.id);
      assert.equal(context.roleKey, "owner");
      assertPermission(context, "billing.manage");


      const cashierUser = await pool.query(
        "INSERT INTO users (email, password_hash, display_name, email_verified_at) VALUES ($1, $2, $3, now()) RETURNING id",
        ["provisioning-cashier@example.test", "test-hash-not-for-production", "Cashier"]
      );
      const cashierRole = await pool.query("SELECT id FROM roles WHERE key = 'cashier'");
      const cashierMembership = await pool.query(
        "INSERT INTO memberships (business_id, user_id, role_id, status, store_access_mode) VALUES ($1, $2, $3, 'active', 'selected_stores') RETURNING id",
        [created.business.id, cashierUser.rows[0].id, cashierRole.rows[0].id]
      );
      const secondStore = await pool.query(
        "INSERT INTO stores (business_id, code, name) VALUES ($1, $2, $3) RETURNING id",
        [created.business.id, "BRANCH-2", "Second Store"]
      );
      await pool.query(
        "INSERT INTO membership_store_access (business_id, membership_id, store_id) VALUES ($1, $2, $3)",
        [created.business.id, cashierMembership.rows[0].id, created.store.id]
      );

      const cashierContext = await resolveBusinessContext(db, {
        userId: cashierUser.rows[0].id,
        businessId: created.business.id,
        storeId: created.store.id
      });
      assert.equal(cashierContext.roleKey, "cashier");
      assert.throws(
        () => assertPermission(cashierContext, "billing.manage"),
        (error) => error instanceof BusinessAccessDeniedError
      );
      await assert.rejects(
        resolveBusinessContext(db, {
          userId: cashierUser.rows[0].id,
          businessId: created.business.id,
          storeId: secondStore.rows[0].id
        }),
        (error) => error instanceof BusinessAccessDeniedError
      );

      await assert.rejects(
        resolveBusinessContext(db, {
          userId: strangerResult.rows[0].id,
          businessId: created.business.id
        }),
        (error) => error instanceof BusinessAccessDeniedError
      );

      await assert.rejects(
        createBusinessWorkspace(db, {
          ownerUserId: strangerResult.rows[0].id,
          businessName: "Must Not Exist",
          storeName: "No Store",
          storeCode: "NONE"
        }).then(async () => {
          throw new Error("Expected unverified owner provisioning to fail.");
        }),
        (error) =>
          error instanceof Error &&
          error.message === "An active, email-verified account is required to create a business."
      );

      const count = await pool.query(
        "SELECT count(*)::int AS count FROM businesses WHERE name = 'Must Not Exist'"
      );
      assert.equal(count.rows[0].count, 0);
    } finally {
      await pool.end();
    }
  }
);
