import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createProduct } from "../dist/modules/inventory/inventory.service.js";
import { auditEvents, inventoryBalances, inventoryMovements } from "../dist/db/schema.js";
import {
  createSupplier, getGoodsReceipt, listGoodsReceipts, listSuppliers,
  PurchaseConflictError, receiveGoods
} from "../dist/modules/purchasing/purchasing.service.js";

test("goods receiving atomically increases stock and records immutable supplier receipt", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `buyer-${suffix}@example.test`,
      displayName: "Store Buyer", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Receiving Test Mart",
      storeName: "Main Store", storeCode: `P-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    const supplier = await createSupplier(db, context, {
      name: "Reliable Foods", phone: "+91 9000000000",
      email: "orders@reliable.example", gstin: "22AAAAA0000A1Z5"
    });
    assert.equal((await listSuppliers(db, context)).length, 1);
    const supplierAudit = await db.select().from(auditEvents).where(sql`business_id = ${context.businessId} AND action = 'supplier.created'`);
    assert.equal(supplierAudit.length, 1);
    assert.deepEqual(supplierAudit[0].metadata, { name: "Reliable Foods" });

    const product = await createProduct(db, context, {
      sku: `FLOUR-${suffix.slice(0, 8)}`, name: "Wheat Flour 1 kg",
      baseUnit: "each", sellingPriceMinor: 6000, costPriceMinor: 4500
    });
    const input = {
      supplierId: supplier.id,
      idempotencyKey: `receipt-${suffix}`,
      items: [{ productId: product.id, quantityMicros: 10_000_000, unitCostMinor: 4500 }]
    };
    const result = await receiveGoods(db, context, input);
    assert.equal(result.replayed, false);
    assert.equal(result.receipt.totalCostMinor, 45000);
    assert.match(result.receipt.receiptNumber, /^GR-\d{8}$/);
    assert.equal(result.items[0].lineCostMinor, 45000);

    const replay = await receiveGoods(db, context, input);
    assert.equal(replay.replayed, true);
    assert.equal(replay.receipt.id, result.receipt.id);
    await assert.rejects(receiveGoods(db, context, {
      ...input,
      items: [{ productId: product.id, quantityMicros: 9_000_000, unitCostMinor: 4500 }]
    }), PurchaseConflictError);

    assert.equal((await listGoodsReceipts(db, context)).length, 1);
    const detail = await getGoodsReceipt(db, context, result.receipt.id);
    assert.equal(detail.items.length, 1);
    const [balance] = await db.select().from(inventoryBalances).where(sql`product_id = ${product.id}`);
    assert.equal(balance.quantityMicros, 10_000_000);
    assert.equal((await db.select().from(inventoryMovements)).length, 1);
    await assert.rejects(db.run(sql`UPDATE goods_receipts SET total_cost_minor = 1 WHERE id = ${result.receipt.id}`));
  } finally {
    await close();
  }
});
