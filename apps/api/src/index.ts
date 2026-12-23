import "dotenv/config";
import { buildApp } from "./app.js";

const requiredEnvironment = ["TURSO_DATABASE_URL", "SUPABASE_URL", "SUPABASE_ANON_KEY"];
const missingEnvironment = requiredEnvironment.filter((key) => !process.env[key]);
if (missingEnvironment.length) throw new Error(`Missing required environment variables: ${missingEnvironment.join(", ")}`);
if (!process.env.TURSO_DATABASE_URL?.startsWith("file:") && !process.env.TURSO_AUTH_TOKEN) {
  throw new Error("TURSO_AUTH_TOKEN is required for a remote Turso database.");
}

const app = buildApp();
const port = Number(process.env.PORT ?? 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be an integer between 1 and 65535.");
const host = process.env.HOST ?? "0.0.0.0";

let shuttingDown = false;
async function shutdown(signal: "SIGINT" | "SIGTERM") {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, "Graceful shutdown started.");
  try {
    await app.close();
  } catch (error) {
    app.log.error(error, "Graceful shutdown failed.");
    process.exitCode = 1;
  }
}
process.once("SIGINT", () => { void shutdown("SIGINT"); });
process.once("SIGTERM", () => { void shutdown("SIGTERM"); });

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
