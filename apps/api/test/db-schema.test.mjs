import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { test } from "node:test";

const databaseUrl = process.env.DATABASE_URL;

test(
  "PostgreSQL migration seeds roles and prevents cross-business store assignments",
  { skip: !databaseUrl },
  async () => {
    const pool = new Pool({ connectionString: databaseUrl });

    try {
      const roleCount = await pool.query("SELECT count(*)::int AS count FROM roles");
      const permissionCount = await pool.query(
        "SELECT count(*)::int AS count FROM permissions"
      );

      assert.equal(roleCount.rows[0].count, 5);
      assert.equal(permissionCount.rows[0].count, 12);

      const userA = await pool.query(
        "INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3) RETURNING id",
        ["owner-a@example.test", "test-hash-not-for-production", "Owner A"]
      );
      const userB = await pool.query(
        "INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3) RETURNING id",
        ["owner-b@example.test", "test-hash-not-for-production", "Owner B"]
      );

      const businessA = await pool.query(
        "INSERT INTO businesses (name, slug, created_by_user_id) VALUES ($1, $2, $3) RETURNING id",
        ["Business A", "business-a-test", userA.rows[0].id]
      );
      const businessB = await pool.query(
        "INSERT INTO businesses (name, slug, created_by_user_id) VALUES ($1, $2, $3) RETURNING id",
        ["Business B", "business-b-test", userB.rows[0].id]
      );

      const storeA = await pool.query(
        "INSERT INTO stores (business_id, code, name) VALUES ($1, $2, $3) RETURNING id",
        [businessA.rows[0].id, "A-01", "Store A"]
      );
      const storeB = await pool.query(
        "INSERT INTO stores (business_id, code, name) VALUES ($1, $2, $3) RETURNING id",
        [businessB.rows[0].id, "B-01", "Store B"]
      );

      const cashierRole = await pool.query(
        "SELECT id FROM roles WHERE key = 'cashier'"
      );
      const membership = await pool.query(
        "INSERT INTO memberships (business_id, user_id, role_id, status, store_access_mode) VALUES ($1, $2, $3, 'active', 'selected_stores') RETURNING id",
        [businessA.rows[0].id, userA.rows[0].id, cashierRole.rows[0].id]
      );

      await pool.query(
        "INSERT INTO membership_store_access (business_id, membership_id, store_id) VALUES ($1, $2, $3)",
        [businessA.rows[0].id, membership.rows[0].id, storeA.rows[0].id]
      );

      await assert.rejects(
        pool.query(
          "INSERT INTO membership_store_access (business_id, membership_id, store_id) VALUES ($1, $2, $3)",
          [businessA.rows[0].id, membership.rows[0].id, storeB.rows[0].id]
        ),
        (error) => error.code === "23503"
      );

      await assert.rejects(
        pool.query(
          "INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3)",
          ["OWNER-A@example.test", "test-hash-not-for-production", "Duplicate"]
        ),
        (error) => error.code === "23505"
      );
    } finally {
      await pool.end();
    }
  }
);
