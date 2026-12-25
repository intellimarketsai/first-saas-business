import test from "node:test";
import assert from "node:assert/strict";
import { app } from "../dist/worker.js";

test("development mock limiter rejects requests after the configured threshold", async () => {
  const env = {
    WEB_ORIGINS: "http://localhost:3000",
    APP_ENV: "test",
    RATE_LIMIT_MODE: "mock",
    RATE_LIMIT_REQUESTS: "1",
    RATE_LIMIT_WINDOW_SECONDS: "60"
  };
  const headers = { "x-forwarded-for": "198.51.100.77" };
  const first = await app.request("/products", { headers }, env);
  const second = await app.request("/products", { headers }, env);
  assert.equal(first.status, 401);
  assert.equal(second.status, 429);
});

test("production mode fails closed when the Cloudflare limiter binding is absent", async () => {
  const response = await app.request("/products", {}, {
    WEB_ORIGINS: "https://shop.example",
    APP_ENV: "production",
    RATE_LIMIT_MODE: "cloudflare"
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /rate-limit binding/i);
});

test("Cloudflare limiter binding enforces a rejected request", async () => {
  const response = await app.request("/products", {}, {
    WEB_ORIGINS: "http://localhost:3000",
    APP_ENV: "test",
    RATE_LIMIT_MODE: "cloudflare",
    API_LIMITER: { limit: async () => ({ success: false }) }
  });
  assert.equal(response.status, 429);
});
