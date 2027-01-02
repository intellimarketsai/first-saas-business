import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";
import test from "node:test";

test("production migration runner applies every ordered SQL migration and is replay-safe", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ai-bos-migration-runner-"));
  const databasePath = join(directory, "migration-test.db");
  const migrationDirectory = fileURLToPath(new URL("../drizzle", import.meta.url));
  const runnerPath = fileURLToPath(new URL("../dist/db/migrate.js", import.meta.url));
  const expected = (await readdir(migrationDirectory)).filter((file) => /^\d+_[a-z0-9_]+\.sql$/i.test(file)).sort();
  const env = { ...process.env, NODE_ENV: "test", TURSO_DATABASE_URL: `file:${databasePath}`, TURSO_AUTH_TOKEN: "" };
  const client = createClient({ url: `file:${databasePath}` });
  try {
    execFileSync(process.execPath, [runnerPath], { env, stdio: "pipe" });
    const first = await client.execute("SELECT id FROM __app_migrations ORDER BY id");
    assert.deepEqual(first.rows.map((row) => String(row.id)), expected);
    const tables = await client.execute("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('businesses','products','hardware_devices','integration_connections') ORDER BY name");
    assert.deepEqual(tables.rows.map((row) => String(row.name)), ["businesses", "hardware_devices", "integration_connections", "products"]);
    const referralColumn = await client.execute("PRAGMA table_info(businesses)");
    assert.ok(referralColumn.rows.some((row) => String(row.name) === "referral_code"), "businesses.referral_code must be migrated");
    const referralIndex = await client.execute("PRAGMA index_list(businesses)");
    assert.ok(referralIndex.rows.some((row) => String(row.name) === "businesses_referral_code_idx"), "referral code lookup index must exist");
    execFileSync(process.execPath, [runnerPath], { env, stdio: "pipe" });
    const second = await client.execute("SELECT id FROM __app_migrations ORDER BY id");
    assert.deepEqual(second.rows.map((row) => String(row.id)), expected);
  } finally {
    await client.close();
    await rm(directory, { recursive: true, force: true });
  }
});
