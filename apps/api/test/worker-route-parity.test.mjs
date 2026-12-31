import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fastify = await readFile(resolve(root, "src/app.ts"), "utf8");
const worker = await readFile(resolve(root, "src/worker.ts"), "utf8");

function routeRegistrations(source) {
  const routes = [];
  const re = /app\.(get|post|put|patch|delete)\s*(?:<([\s\S]*?)>)?\s*\(\s*(["'`])([^"'`]+)\3/g;
  for (const match of source.matchAll(re)) {
    let path = match[4].replace(/\$\{([A-Za-z0-9_]+)\}/g, ":$1");
    routes.push({ method: match[1].toUpperCase(), path });
  }
  return routes;
}

function expandGenerated(routes) {
  return routes.flatMap(({ method, path }) => {
    if (path.includes(":action")) {
      return ["suspend", "reactivate"].map((action) => ({
        method, path: path.replace(":action", action)
      }));
    }
    return [{ method, path }];
  });
}

function key(route) { return `${route.method} ${route.path}`; }

test("Hono Worker covers every Fastify runtime route (99/99)", () => {
  const fastifyRoutes = expandGenerated(routeRegistrations(fastify));
  const workerRoutes = expandGenerated(routeRegistrations(worker));
  const fastifySet = new Set(fastifyRoutes.map(key));
  const workerSet = new Set(workerRoutes.map(key));
  const missing = [...fastifySet].filter((route) => !workerSet.has(route)).sort();
  const extra = [...workerSet].filter((route) => !fastifySet.has(route)).sort();

  assert.equal(fastifyRoutes.length, 99, `Fastify runtime route count changed: ${fastifyRoutes.length}`);
  assert.equal(fastifySet.size, 99, "Fastify route inventory contains duplicate method/path pairs");
  assert.deepEqual(missing, [], `Worker is missing routes:\n${missing.join("\n")}`);
  assert.deepEqual(extra, [], `Worker has routes absent from Fastify:\n${extra.join("\n")}`);
  assert.equal(workerSet.size, 99, "Worker runtime route coverage must equal 97");
});

test("Worker customer and subscription-plan GET responses match Fastify contracts", () => {
  const customerStart = worker.indexOf("app.get(\"/customers/:customerId\"");
  const customerEnd = worker.indexOf("app.get(\"/team/members\"", customerStart);
  const customerRoute = worker.slice(customerStart, customerEnd);
  assert.ok(customerRoute.includes("return result ? c.json(result)"));
  assert.ok(!customerRoute.includes("customer: result"));
  const plansStart = worker.indexOf("app.get(\"/saas/plans\"");
  const plansEnd = worker.indexOf("app.get(\"/saas/subscription\"", plansStart);
  const plansRoute = worker.slice(plansStart, plansEnd);
  assert.ok(plansRoute.includes("workerContext(c, false, false)"));
  assert.ok(plansRoute.includes("businessId: ctx.businessId"));
});
