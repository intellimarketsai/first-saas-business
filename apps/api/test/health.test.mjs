import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { buildApp } from "../dist/app.js";

const app = buildApp();

before(async () => {
  await app.ready();
});

after(async () => {
  await app.close();
});

test("GET /health returns the API service status", async () => {
  const response = await app.inject({
    method: "GET",
    url: "/health"
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    status: "ok",
    service: "ai-bos-api",
    version: "0.1.0"
  });
});
