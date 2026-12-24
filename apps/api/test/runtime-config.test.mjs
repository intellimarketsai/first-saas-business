import test from "node:test";
import assert from "node:assert/strict";
import { loadRuntimeConfig } from "../dist/config.js";

const base = {
  NODE_ENV: "test",
  TURSO_DATABASE_URL: "file:/tmp/ai-bos-test.db",
  SUPABASE_URL: "http://localhost:54321",
  SUPABASE_ANON_KEY: "test-anon-key"
};

test("loads safe local development defaults", () => {
  const config = loadRuntimeConfig({ ...base, NODE_ENV: "development" });
  assert.equal(config.port, 4000);
  assert.equal(config.host, "0.0.0.0");
  assert.deepEqual(config.webOrigins, ["http://localhost:3000"]);
});

test("requires explicit production browser origins", () => {
  assert.throws(() => loadRuntimeConfig({ ...base, NODE_ENV: "production", SUPABASE_URL: "https://project.supabase.co" }), /WEB_ORIGINS/);
});

test("accepts explicit HTTPS production origins", () => {
  const config = loadRuntimeConfig({
    ...base, NODE_ENV: "production", SUPABASE_URL: "https://project.supabase.co",
    WEB_ORIGINS: "https://app.example.com,https://admin.example.com",
    TURSO_DATABASE_URL: "libsql://db-name.turso.io", TURSO_AUTH_TOKEN: "server-token"
  });
  assert.deepEqual(config.webOrigins, ["https://app.example.com", "https://admin.example.com"]);
});

test("rejects wildcard, path-bearing and insecure production origins", () => {
  for (const origin of ["*", "https://app.example.com/path", "http://app.example.com"]) {
    assert.throws(() => loadRuntimeConfig({
      ...base, NODE_ENV: "production", SUPABASE_URL: "https://project.supabase.co",
      WEB_ORIGINS: origin, TURSO_DATABASE_URL: "libsql://db-name.turso.io",
      TURSO_AUTH_TOKEN: "server-token"
    }), /WEB_ORIGINS/);
  }
});

test("requires a Turso token for remote databases", () => {
  assert.throws(() => loadRuntimeConfig({
    ...base, TURSO_DATABASE_URL: "libsql://db-name.turso.io"
  }), /TURSO_AUTH_TOKEN/);
});

test("rejects unsupported database schemes", () => {
  assert.throws(() => loadRuntimeConfig({ ...base, TURSO_DATABASE_URL: "postgres://localhost/db" }), /TURSO_DATABASE_URL/);
});

test("rejects invalid ports and missing Supabase credentials", () => {
  assert.throws(() => loadRuntimeConfig({ ...base, PORT: "70000" }), /PORT/);
  assert.throws(() => loadRuntimeConfig({ ...base, SUPABASE_ANON_KEY: "" }), /SUPABASE_ANON_KEY/);
});

test("rejects local HTTP Supabase URLs in production", () => {
  assert.throws(() => loadRuntimeConfig({
    ...base, NODE_ENV: "production", SUPABASE_URL: "http://localhost:54321",
    WEB_ORIGINS: "https://app.example.com", TURSO_DATABASE_URL: "libsql://db-name.turso.io",
    TURSO_AUTH_TOKEN: "server-token"
  }), /SUPABASE_URL/);
});
