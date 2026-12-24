import test from "node:test";
import assert from "node:assert/strict";
import { createRequestRateLimiter } from "../dist/security.js";

test("allows requests up to the configured limit and rejects the next request", () => {
  let now = 1_000;
  const limiter = createRequestRateLimiter({ windowMs: 10_000, now: () => now });
  assert.deepEqual(limiter.consume("client:write", 2), {
    allowed: true, limit: 2, remaining: 1, resetAt: 11_000, retryAfterSeconds: 10
  });
  assert.equal(limiter.consume("client:write", 2).allowed, true);
  const rejected = limiter.consume("client:write", 2);
  assert.equal(rejected.allowed, false);
  assert.equal(rejected.remaining, 0);
  assert.equal(rejected.retryAfterSeconds, 10);
  now = 11_000;
  assert.equal(limiter.consume("client:write", 2).allowed, true);
});

test("keeps independent clients and buckets isolated", () => {
  const limiter = createRequestRateLimiter();
  assert.equal(limiter.consume("client-a:write", 1).allowed, true);
  assert.equal(limiter.consume("client-a:write", 1).allowed, false);
  assert.equal(limiter.consume("client-b:write", 1).allowed, true);
  assert.equal(limiter.consume("client-a:read", 1).allowed, true);
});

test("rejects invalid keys, limits and capacities", () => {
  const limiter = createRequestRateLimiter();
  assert.throws(() => limiter.consume("", 1), /key/);
  assert.throws(() => limiter.consume("client", 0), /limit/);
  assert.throws(() => createRequestRateLimiter({ windowMs: 0 }), /window/);
  assert.throws(() => createRequestRateLimiter({ maxEntries: 0 }), /capacity/);
});

test("bounds the number of tracked client buckets", () => {
  let now = 0;
  const limiter = createRequestRateLimiter({ windowMs: 100, maxEntries: 2, now: () => now });
  limiter.consume("a", 10);
  limiter.consume("b", 10);
  limiter.consume("c", 10);
  assert.equal(limiter.consume("c", 10).allowed, true);
  now = 101;
  assert.equal(limiter.consume("d", 10).allowed, true);
});
