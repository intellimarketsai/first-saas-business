import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";

const url = process.env.TURSO_DATABASE_URL;
if (!url) throw new Error("TURSO_DATABASE_URL must be configured before applying migrations.");

const client = createClient({
  url,
  authToken: process.env.TURSO_AUTH_TOKEN
});

try {
  await migrate(drizzle(client), {
    migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url))
  });
} finally {
  await client.close();
}
