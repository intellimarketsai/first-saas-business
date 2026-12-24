import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { createClient } from "@libsql/client";

const url = process.env.TURSO_DATABASE_URL;
if (!url) throw new Error("TURSO_DATABASE_URL must be configured before applying migrations.");
const authToken = process.env.TURSO_AUTH_TOKEN;
if (!url.startsWith("file:") && !authToken) {
  throw new Error("TURSO_AUTH_TOKEN is required when applying migrations to a remote Turso database.");
}

const client = createClient({
  url,
  authToken: authToken || undefined
});

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

try {
  await client.execute("PRAGMA foreign_keys = ON");
  await client.executeMultiple(`
    CREATE TABLE IF NOT EXISTS __app_migrations (
      id TEXT PRIMARY KEY NOT NULL,
      applied_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
    );
  `);

  const appliedResult = await client.execute("SELECT id FROM __app_migrations");
  const applied = new Set(appliedResult.rows.map((row) => String(row.id)));
  const migrationFiles = (await readdir(migrationsFolder))
    .filter((file) => /^\\d+_[a-z0-9_]+\\.sql$/i.test(file))
    .sort();

  for (const file of migrationFiles) {
    if (applied.has(file)) continue;

    const sql = await readFile(join(migrationsFolder, file), "utf8");
    const migrationId = file.replaceAll("'", "''");

    try {
      await client.executeMultiple(`
        BEGIN IMMEDIATE;
        ${sql}
        INSERT INTO __app_migrations (id) VALUES ('${migrationId}');
        COMMIT;
      `);
    } catch (error) {
      try {
        await client.execute("ROLLBACK");
      } catch {
        // The SQLite transaction may already have been rolled back by the driver.
      }
      throw new Error(`Failed to apply database migration ${file}.`, { cause: error });
    }
  }
} finally {
  await client.close();
}
