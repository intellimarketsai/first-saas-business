import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

export async function createTestDatabase() {
  const directory = await mkdtemp(join(tmpdir(), "ai-bos-test-"));
  const client = createClient({ url: `file:${join(directory, "test.db")}` });
  await client.execute("PRAGMA foreign_keys = ON");
  const db = drizzle(client);
  try {
    const migrationsDirectory = fileURLToPath(new URL("../../drizzle", import.meta.url));
    const migrationFiles = (await readdir(migrationsDirectory))
      .filter((file) => file.endsWith(".sql") && /^\d+_/.test(file))
      .sort();
    for (const file of migrationFiles) {
      const migrationSql = await readFile(join(migrationsDirectory, file), "utf8");
      await client.executeMultiple(migrationSql);
    }
  } catch (error) {
    await client.close();
    await rm(directory, { recursive: true, force: true });
    throw error;
  }

  return {
    db,
    client,
    close: async () => {
      await client.close();
      await rm(directory, { recursive: true, force: true });
    }
  };
}
