import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { schema } from "./schema.js";

export function createDatabase(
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

  return {
    db: drizzle(client, { schema }),
    close: () => client.close()
  };
}
