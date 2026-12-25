import test from "node:test";
import assert from "node:assert/strict";
import { app } from "../dist/worker.js";

const env = {
  WEB_ORIGINS: "http://localhost:3000",
  APP_ENV: "test"
};

test("Worker health endpoint is public and returns security headers", async () => {
  const response = await app.request("/health", {
    headers: { Origin: "http://localhost:3000" }
  }, env);

  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "ok");
  assert.ok(response.headers.get("x-request-id"));
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:3000");
});

test("business routes reject requests without a bearer token", async () => {
  const response = await app.request("/products", {}, env);
  assert.equal(response.status, 401);
  assert.match((await response.json()).error, /bearer access token/i);
});

test("unapproved browser origins are not reflected by CORS", async () => {
  const response = await app.request("/health", {
    headers: { Origin: "https://unapproved.example" }
  }, env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("readiness fails closed when database bindings are absent", async () => {
  const response = await app.request("/ready", {}, env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).status, "not_ready");
});
