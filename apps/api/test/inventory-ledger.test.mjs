import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import {
  createProduct, InsufficientStockError, InventoryConflictError, recordInventoryMovement
} from "../dist/modules/inventory/inventory.service.js";
import { inventoryMovements } from "../dist/db/schema.js";

test("product catalogue and inventory ledger preserve stock, idempotency and tenant boundaries", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `inventory-${suffix}@example.test`,
      displayName: "Inventory Owner", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Inventory Test Mart",
      storeName: "Main Store", storeCode: `I-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    const product = await createProduct(db, context, {
      sku: `SKU-${suffix.slice(0, 8)}`, name: "Rice 1 kg", baseUnit: "each",
      sellingPriceMinor: 6500, costPriceMinor: 5100, taxRateBps: 500, barcode: `890${suffix.slice(0, 10)}`
    });

    const receipt = await recordInventoryMovement(db, context, {
      productId: product.id, movementType: "opening", quantityDeltaMicros: 5_000_000,
      unitCostMinor: 5100, idempotencyKey: `opening-${suffix}`
    });
    assert.equal(receipt.balance.quantityMicros, 5_000_000);

    const saleInput = {
      productId: product.id, movementType: "sale", quantityDeltaMicros: -2_000_000,
      unitCostMinor: 5100, idempotencyKey: `sale-${suffix}`
    };
    const sale = await recordInventoryMovement(db, context, saleInput);
    assert.equal(sale.balance.quantityMicros, 3_000_000);

    const replay = await recordInventoryMovement(db, context, saleInput);
    assert.equal(replay.replayed, true);
    assert.equal(replay.movement.id, sale.movement.id);
    assert.equal(replay.balance.quantityMicros, 3_000_000);

    await assert.rejects(recordInventoryMovement(db, context, {
      ...saleInput, quantityDeltaMicros: -1_000_000, idempotencyKey: `sale-${suffix}`
    }), InventoryConflictError);

    await assert.rejects(recordInventoryMovement(db, context, {
      productId: product.id, movementType: "sale", quantityDeltaMicros: -4_000_000,
      idempotencyKey: `oversell-${suffix}`
    }), InsufficientStockError);

    const count = await db.select().from(inventoryMovements);
    assert.equal(count.length, 2);

    await assert.rejects(createProduct(db, context, {
      sku: product.sku.toLowerCase(), name: "Duplicate SKU", baseUnit: "each", sellingPriceMinor: 100
    }));
  } finally {
    await close();
  }
});
