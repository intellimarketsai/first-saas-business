import { tmpdir } from "node:os";
import { join } from "node:path";
import { rm } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { createDatabase } from "../dist/db/client.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";

test("Turso migration seeds roles and blocks cross-business store assignments", async () => {
  const { client, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const roles = await client.execute("SELECT count(*) AS count FROM roles");
    const permissions = await client.execute("SELECT count(*) AS count FROM permissions");
    assert.equal(Number(roles.rows[0].count), 5);
    assert.equal(Number(permissions.rows[0].count), 16);
    const voidPermission = await client.execute("SELECT id FROM permissions WHERE key = 'pos.void'");
    assert.equal(voidPermission.rows.length, 1);

    const userA = randomUUID();
    const userB = randomUUID();
    await client.batch([
      { sql: "INSERT INTO users (id,email,display_name) VALUES (?,?,?)", args: [userA, `a-${suffix}@example.test`, "Owner A"] },
      { sql: "INSERT INTO users (id,email,display_name) VALUES (?,?,?)", args: [userB, `b-${suffix}@example.test`, "Owner B"] }
    ], "write");

    const businessA = randomUUID();
    const businessB = randomUUID();
    await client.batch([
      { sql: "INSERT INTO businesses (id,name,slug,created_by_user_id) VALUES (?,?,?,?)", args: [businessA, "Business A", `business-a-${suffix}`, userA] },
      { sql: "INSERT INTO businesses (id,name,slug,created_by_user_id) VALUES (?,?,?,?)", args: [businessB, "Business B", `business-b-${suffix}`, userB] }
    ], "write");

    const storeA = randomUUID();
    const storeB = randomUUID();
    await client.batch([
      { sql: "INSERT INTO stores (id,business_id,code,name) VALUES (?,?,?,?)", args: [storeA, businessA, "A-01", "Store A"] },
      { sql: "INSERT INTO stores (id,business_id,code,name) VALUES (?,?,?,?)", args: [storeB, businessB, "B-01", "Store B"] }
    ], "write");

    const membershipId = randomUUID();
    const cashierRole = await client.execute("SELECT id FROM roles WHERE key = 'cashier'");
    await client.execute({
      sql: "INSERT INTO memberships (id,business_id,user_id,role_id,status,store_access_mode) VALUES (?,?,?,?,'active','selected_stores')",
      args: [membershipId, businessA, userA, cashierRole.rows[0].id]
    });
    await client.execute({
      sql: "INSERT INTO membership_store_access (business_id,membership_id,store_id) VALUES (?,?,?)",
      args: [businessA, membershipId, storeA]
    });

    await assert.rejects(client.execute({
      sql: "INSERT INTO membership_store_access (business_id,membership_id,store_id) VALUES (?,?,?)",
      args: [businessA, membershipId, storeB]
    }));

    await assert.rejects(client.execute({
      sql: "INSERT INTO users (id,email,display_name) VALUES (?,?,?)",
      args: [randomUUID(), `A-${suffix}@example.test`, "Duplicate email"]
    }));
  } finally {
    await close();
  }
});

test("runtime database factory enables foreign key enforcement on its connection", async () => {
  const path = join(tmpdir(), `ai-bos-foreign-keys-${randomUUID()}.db`);
  const database = await createDatabase(`file:${path}`);
  try {
    const result = await database.db.run(sql`PRAGMA foreign_keys`);
    assert.equal(Number(result.rows[0].foreign_keys), 1);
  } finally {
    await database.close();
    await rm(path, { force: true });
  }
});
