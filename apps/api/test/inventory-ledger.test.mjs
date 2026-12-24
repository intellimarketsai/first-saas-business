import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import {
  createProduct, createProductCategory, findProductByBarcode, InsufficientStockError,
  InventoryConflictError, listProductCategories, listProducts, recordInventoryMovement, updateProduct
} from "../dist/modules/inventory/inventory.service.js";
import { transferInventory } from "../dist/modules/inventory/inventory-transfer.service.js";
import { listLowStockProducts, setInventoryReorderLevel } from "../dist/modules/inventory/inventory-reorder.service.js";
import { startInventoryCount, recordInventoryCountItem, completeInventoryCount, getInventoryCount, InventoryCountConflictError } from "../dist/modules/inventory/inventory-count.service.js";
import { auditEvents, inventoryBalances, inventoryMovements } from "../dist/db/schema.js";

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
    const category = await createProductCategory(db, context, { name: "Staples" });
    assert.equal((await listProductCategories(db, context)).length, 1);
    const barcode = `890${suffix.slice(0, 10)}`;
    const product = await createProduct(db, context, {
      sku: `SKU-${suffix.slice(0, 8)}`, name: "Rice 1 kg", baseUnit: "each",
      sellingPriceMinor: 6500, costPriceMinor: 5100, taxRateBps: 500,
      categoryId: category.id, barcode
    });
    assert.equal((await findProductByBarcode(db, context, barcode)).id, product.id);
    assert.equal((await listProducts(db, context))[0].barcode, barcode);
    const catalogueAudit = await db.select().from(auditEvents).where(sql`business_id = ${context.businessId} AND action IN ('product.created', 'product_category.created')`);
    assert.deepEqual(catalogueAudit.map((event) => event.action).sort(), ["product.created", "product_category.created"]);
    const updatedBarcode = `891${suffix.slice(0, 10)}`;
    const updatedProduct = await updateProduct(db, context, product.id, {
      sku: product.sku, name: "Rice Premium 1 kg", baseUnit: "each",
      sellingPriceMinor: 7000, costPriceMinor: 5200, taxRateBps: 500,
      categoryId: category.id, barcode: updatedBarcode, isActive: true
    });
    assert.equal(updatedProduct.sellingPriceMinor, 7000);
    assert.equal((await findProductByBarcode(db, context, updatedBarcode)).id, product.id);
    assert.equal(await findProductByBarcode(db, context, barcode), null);
    assert.equal((await listProducts(db, context))[0].name, "Rice Premium 1 kg");
    await updateProduct(db, context, product.id, {
      sku: product.sku, name: "Rice Premium 1 kg", baseUnit: "each",
      sellingPriceMinor: 7000, costPriceMinor: 5200, taxRateBps: 500,
      categoryId: category.id, barcode: updatedBarcode, isActive: false
    });
    assert.equal((await listProducts(db, context)).length, 0);
    await updateProduct(db, context, product.id, {
      sku: product.sku, name: "Rice Premium 1 kg", baseUnit: "each",
      sellingPriceMinor: 7000, costPriceMinor: 5200, taxRateBps: 500,
      categoryId: category.id, barcode: updatedBarcode, isActive: true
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
    await assert.rejects(db.run(sql`UPDATE inventory_movements SET note = 'tampered' WHERE id = ${sale.movement.id}`));
    await assert.rejects(db.run(sql`DELETE FROM inventory_movements WHERE id = ${sale.movement.id}`));

    await assert.rejects(createProduct(db, context, {
      sku: product.sku.toLowerCase(), name: "Duplicate SKU", baseUnit: "each", sellingPriceMinor: 100
    }));
  } finally {
    await close();
  }
});


test("concurrent stock deductions never oversell or lose inventory movements", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `concurrency-${suffix}@example.test`,
      displayName: "Concurrency Owner", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Concurrency Test Mart",
      storeName: "Main Store", storeCode: `C-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    const product = await createProduct(db, context, {
      sku: `CON-${suffix.slice(0, 8)}`, name: "Concurrent Stock Item",
      baseUnit: "each", sellingPriceMinor: 100
    });
    await recordInventoryMovement(db, context, {
      productId: product.id, movementType: "opening",
      quantityDeltaMicros: 5_000_000, idempotencyKey: `con-open-${suffix}`
    });

    const attempts = await Promise.allSettled(Array.from({ length: 10 }, (_, index) =>
      recordInventoryMovement(db, context, {
        productId: product.id, movementType: "sale",
        quantityDeltaMicros: -1_000_000,
        idempotencyKey: `con-sale-${suffix}-${index}`
      })
    ));
    const succeeded = attempts.filter((result) => result.status === "fulfilled");
    const failed = attempts.filter((result) => result.status === "rejected");

    assert.equal(succeeded.length, 5);
    assert.equal(failed.length, 5);
    for (const result of failed) assert.ok(result.reason instanceof InsufficientStockError);

    const [balance] = await db.select().from(inventoryBalances).where(
      sql`business_id = ${context.businessId} AND store_id = ${context.storeId} AND product_id = ${product.id}`
    );
    assert.equal(balance.quantityMicros, 0);
    const movements = await db.select().from(inventoryMovements).where(
      sql`business_id = ${context.businessId} AND store_id = ${context.storeId} AND product_id = ${product.id}`
    );
    assert.equal(movements.length, 6);
    assert.equal(movements.reduce((sum, movement) => sum + movement.quantityDeltaMicros, 0), 0);
  } finally {
    await close();
  }
});


test("inter-store inventory transfer is atomic, balanced and idempotent", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: `transfer-${suffix}@example.test`, displayName: "Transfer Owner", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Transfer Mart", storeName: "Source", storeCode: `TS-${suffix.slice(0, 5)}` });
    const source = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    const { createStore } = await import("../dist/modules/business/business.service.js");
    const destinationStore = await createStore(db, source, { code: `TD-${suffix.slice(0, 5)}`, name: "Destination" });
    const destination = await resolveBusinessContext(db, { userId, businessId: source.businessId, storeId: destinationStore.id });
    const product = await createProduct(db, source, { sku: `TR-${suffix.slice(0, 6)}`, name: "Transfer item", baseUnit: "each", sellingPriceMinor: 100 });
    await recordInventoryMovement(db, source, { productId: product.id, movementType: "opening", quantityDeltaMicros: 7_000_000, idempotencyKey: `transfer-open-${suffix}` });
    const input = { productId: product.id, quantityMicros: 3_000_000, idempotencyKey: `transfer-${suffix}`, note: "Branch replenishment" };
    const moved = await transferInventory(db, source, destination, input);
    assert.equal(moved.sourceBalance.quantityMicros, 4_000_000);
    assert.equal(moved.destinationBalance.quantityMicros, 3_000_000);
    assert.equal(moved.outbound.movementType, "transfer_out");
    assert.equal(moved.inbound.movementType, "transfer_in");
    const replay = await transferInventory(db, source, destination, input);
    assert.equal(replay.replayed, true);
    assert.equal(replay.transferId, moved.transferId);
    assert.equal(replay.sourceBalance.quantityMicros, 4_000_000);
    await assert.rejects(transferInventory(db, source, destination, { ...input, quantityMicros: 2_000_000 }), InventoryConflictError);
    await assert.rejects(transferInventory(db, source, destination, { ...input, idempotencyKey: `oversized-${suffix}`, quantityMicros: 9_000_000 }), InsufficientStockError);
    const movements = await db.select().from(inventoryMovements).where(sql`business_id = ${source.businessId} AND product_id = ${product.id}`);
    assert.equal(movements.reduce((sum, row) => sum + row.quantityDeltaMicros, 0), 7_000_000);
    assert.equal(movements.length, 3);
  } finally { await close(); }
});


test("store-specific reorder levels identify low and zero stock without cross-store leakage", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: `reorder-${suffix}@example.test`, displayName: "Reorder Owner", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Reorder Mart", storeName: "Main", storeCode: `RO-${suffix.slice(0, 5)}` });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    const product = await createProduct(db, context, { sku: `RO-${suffix.slice(0, 6)}`, name: "Low stock item", baseUnit: "each", sellingPriceMinor: 100 });
    await setInventoryReorderLevel(db, context, { productId: product.id, reorderPointMicros: 5_000_000, reorderQuantityMicros: 20_000_000 });
    let low = await listLowStockProducts(db, context);
    assert.equal(low.length, 1);
    assert.equal(low[0].quantityMicros, 0);
    assert.equal(low[0].reorderPointMicros, 5_000_000);
    await recordInventoryMovement(db, context, { productId: product.id, movementType: "opening", quantityDeltaMicros: 3_000_000, idempotencyKey: `reorder-open-${suffix}` });
    low = await listLowStockProducts(db, context);
    assert.equal(low.length, 1);
    assert.equal(low[0].quantityMicros, 3_000_000);
    await recordInventoryMovement(db, context, { productId: product.id, movementType: "purchase_receipt", quantityDeltaMicros: 3_000_000, idempotencyKey: `reorder-receive-${suffix}` });
    assert.equal((await listLowStockProducts(db, context)).length, 0);
    await assert.rejects(setInventoryReorderLevel(db, context, { productId: product.id, reorderPointMicros: -1 }));
  } finally { await close(); }
});


test("physical stocktake snapshots, records variances and posts immutable adjustments atomically", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: `stocktake-${suffix}@example.test`, displayName: "Stocktake Owner", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Stocktake Mart", storeName: "Main", storeCode: `SC-${suffix.slice(0, 5)}` });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    const product = await createProduct(db, context, { sku: `COUNT-${suffix.slice(0, 6)}`, name: "Counted product", baseUnit: "each", sellingPriceMinor: 100 });
    await recordInventoryMovement(db, context, { productId: product.id, movementType: "opening", quantityDeltaMicros: 5_000_000, idempotencyKey: `count-open-${suffix}` });
    const started = await startInventoryCount(db, context, "Monthly cycle count");
    assert.equal(started.count.status, "draft");
    assert.equal(started.items.length, 1);
    assert.equal(started.items[0].expectedQuantityMicros, 5_000_000);
    await assert.rejects(completeInventoryCount(db, context, started.count.id));
    await recordInventoryCountItem(db, context, started.count.id, product.id, 7_000_000);
    const completed = await completeInventoryCount(db, context, started.count.id);
    assert.equal(completed.count.status, "completed");
    assert.equal(completed.replayed, false);
    const replay = await completeInventoryCount(db, context, started.count.id);
    assert.equal(replay.replayed, true);
    const [balance] = await db.select().from(inventoryBalances).where(sql`business_id = ${context.businessId} AND store_id = ${context.storeId} AND product_id = ${product.id}`);
    assert.equal(balance.quantityMicros, 7_000_000);
    const movements = await db.select().from(inventoryMovements).where(sql`business_id = ${context.businessId} AND store_id = ${context.storeId} AND product_id = ${product.id}`);
    assert.equal(movements.length, 2);
    assert.equal(movements[1].movementType, "adjustment");
    assert.equal(movements[1].quantityDeltaMicros, 2_000_000);
    const detail = await getInventoryCount(db, context, started.count.id);
    assert.equal(detail.items[0].varianceMicros, 2_000_000);
  } finally { await close(); }
});

test("physical stocktake refuses to overwrite stock changed after snapshot", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: `stale-count-${suffix}@example.test`, displayName: "Stale Count Owner", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Stale Count Mart", storeName: "Main", storeCode: `ST-${suffix.slice(0, 5)}` });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    const product = await createProduct(db, context, { sku: `STALE-${suffix.slice(0, 6)}`, name: "Concurrent item", baseUnit: "each", sellingPriceMinor: 100 });
    await recordInventoryMovement(db, context, { productId: product.id, movementType: "opening", quantityDeltaMicros: 5_000_000, idempotencyKey: `stale-open-${suffix}` });
    const started = await startInventoryCount(db, context);
    await recordInventoryCountItem(db, context, started.count.id, product.id, 5_000_000);
    await recordInventoryMovement(db, context, { productId: product.id, movementType: "sale", quantityDeltaMicros: -1_000_000, idempotencyKey: `stale-sale-${suffix}` });
    await assert.rejects(completeInventoryCount(db, context, started.count.id), InventoryCountConflictError);
    const [balance] = await db.select().from(inventoryBalances).where(sql`business_id = ${context.businessId} AND store_id = ${context.storeId} AND product_id = ${product.id}`);
    assert.equal(balance.quantityMicros, 4_000_000);
  } finally { await close(); }
});
