import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { schema } from "./schema.js";

export async function createDatabase(
  url = process.env.TURSO_DATABASE_URL,
  authToken = process.env.TURSO_AUTH_TOKEN
) {
  if (!url) {
    throw new Error("TURSO_DATABASE_URL is required to connect to Turso.");
  }

  const client = createClient({
    url,
    authToken: authToken || undefined
  });

  try {
    await client.execute("PRAGMA foreign_keys = ON");
  } catch (error) {
    await client.close();
    throw error;
  }

  return {
    db: drizzle(client, { schema }),
    close: () => client.close()
  };
}
