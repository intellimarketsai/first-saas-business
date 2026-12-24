import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createProduct, recordInventoryMovement } from "../dist/modules/inventory/inventory.service.js";
import { createSale } from "../dist/modules/sales/sales.service.js";
import { openStoreDay } from "../dist/modules/operations/store-day.service.js";
import { runBusinessAgents, AgentValidationError } from "../dist/modules/ai/agent.service.js";

test("business agents produce explainable, prioritized recommendations without executing mutations", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: `agent-${suffix}@example.test`, displayName: "Agent Owner", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Agent Test Mart", storeName: "Main", storeCode: `AG-${suffix.slice(0, 6)}` });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    const opened = await openStoreDay(db, context, { openingCashMinor: 100, idempotencyKey: `agent-open-${suffix}` });
    const product = await createProduct(db, context, { sku: `AG-${suffix.slice(0, 6)}`, name: "Rice", baseUnit: "kg", sellingPriceMinor: 100, costPriceMinor: 200, taxRateBps: 0 });
    await recordInventoryMovement(db, context, { productId: product.id, movementType: "opening", quantityDeltaMicros: 1_000_000, unitCostMinor: 200, idempotencyKey: `agent-stock-${suffix}` });
    await createSale(db, context, { idempotencyKey: `agent-sale-${suffix}`, items: [{ productId: product.id, quantityMicros: 1_000_000 }], payments: [{ method: "cash", amountMinor: 100 }] });
    const result = await runBusinessAgents(db, context, { from: opened.session.businessDate, to: opened.session.businessDate });
    assert.equal(result.mode, "deterministic_business_agents");
    assert.ok(result.findings.some((finding) => finding.id === "profitability-negative-margin"));
    assert.equal(result.safety.actionsExecuted, 0);
    assert.equal(result.safety.approvalRequired, true);
    await assert.rejects(runBusinessAgents(db, { ...context, permissions: [] }, { from: opened.session.businessDate, to: opened.session.businessDate }), AgentValidationError);
  } finally { await close(); }
});
