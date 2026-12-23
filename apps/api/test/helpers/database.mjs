import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

export async function createTestDatabase() {
  const directory = await mkdtemp(join(tmpdir(), "ai-bos-test-"));
  const client = createClient({ url: `file:${join(directory, "test.db")}` });
  const db = drizzle(client);
  try {
    const migrationPath = fileURLToPath(
      new URL("../../drizzle/0000_identity_business_foundation.sql", import.meta.url)
    );
    const migrationSql = await readFile(migrationPath, "utf8");
    await client.executeMultiple(migrationSql);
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
