import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createProduct, recordInventoryMovement } from "../dist/modules/inventory/inventory.service.js";
import { startInventoryCount, recordInventoryCountItem, completeInventoryCount } from "../dist/modules/inventory/inventory-count.service.js";
import { createSupplier, receiveGoods } from "../dist/modules/purchasing/purchasing.service.js";
import { createSupplierInvoice } from "../dist/modules/purchasing/supplier-payables.service.js";
import { journalEntries, journalLines, inventoryBalances, inventoryMovements } from "../dist/db/schema.js";

test("opening, shrinkage, count variance, receipt and invoice matching post balanced journals", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: "inventory-" + suffix + "@example.test", displayName: "Inventory Accountant", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Inventory Accounting Mart", storeName: "Main Store", storeCode: "IA-" + suffix.slice(0, 6) });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    const product = await createProduct(db, context, { sku: "SKU-" + suffix.slice(0, 8), name: "Rice", baseUnit: "kg", sellingPriceMinor: 8000, costPriceMinor: 5000 });
    const supplier = await createSupplier(db, context, { name: "Test Supplier " + suffix.slice(0, 6) });

    await recordInventoryMovement(db, context, { productId: product.id, movementType: "opening", quantityDeltaMicros: 10_000_000, unitCostMinor: 5000, idempotencyKey: "opening-" + suffix });
    await recordInventoryMovement(db, context, { productId: product.id, movementType: "damage", quantityDeltaMicros: -1_000_000, unitCostMinor: 5000, idempotencyKey: "damage-" + suffix });

    const receipt = await receiveGoods(db, context, { supplierId: supplier.id, idempotencyKey: "receipt-" + suffix, items: [{ productId: product.id, quantityMicros: 5_000_000, unitCostMinor: 6000 }] });
    const invoice = await createSupplierInvoice(db, context, { supplierId: supplier.id, invoiceNumber: "INV-" + suffix.slice(0, 8), totalMinor: 31_000, goodsReceiptId: receipt.receipt.id, idempotencyKey: "invoice-" + suffix });
    assert.equal(invoice.replayed, false);

    const count = await startInventoryCount(db, context, "Physical count");
    await recordInventoryCountItem(db, context, count.count.id, product.id, 13_000_000);
    await completeInventoryCount(db, context, count.count.id);

    const entries = await db.select().from(journalEntries);
    const lines = await db.select().from(journalLines);
    for (const entry of entries) {
      const entryLines = lines.filter(line => line.journalEntryId === entry.id);
      const debits = entryLines.reduce((sum, line) => sum + BigInt(line.debitMinor), 0n);
      const credits = entryLines.reduce((sum, line) => sum + BigInt(line.creditMinor), 0n);
      assert.equal(debits, credits, "journal " + entry.entryNumber + " must balance");
    }
    const accounts = new Map((await db.select().from(journalLines)).map(line => [line.accountId, line]));
    assert.ok(entries.some(entry => entry.sourceType === "goods_receipt"));
    assert.ok(entries.some(entry => entry.sourceType === "supplier_invoice"));
    assert.ok(entries.some(entry => entry.sourceType === "inventory_count"));
    const balance = await db.select().from(inventoryBalances).where(sql`business_id = ${context.businessId} and store_id = ${context.storeId} and product_id = ${product.id}`);
    assert.equal(balance[0].quantityMicros, 13_000_000);
    assert.equal((await db.select().from(inventoryMovements)).length, 4);
    assert.ok(accounts.size > 0);
  } finally {
    await close();
  }
});

test("inventory journal failure rolls back the stock movement and balance", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: "rollback-" + suffix + "@example.test", displayName: "Rollback Tester", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Rollback Mart", storeName: "Main Store", storeCode: "RB-" + suffix.slice(0, 6) });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    const product = await createProduct(db, context, { sku: "RB-" + suffix.slice(0, 8), name: "Sugar", baseUnit: "kg", sellingPriceMinor: 7000, costPriceMinor: 4000 });
    await db.run(sql.raw("CREATE TRIGGER reject_inventory_test_journal BEFORE INSERT ON journal_entries WHEN NEW.source_type = 'inventory_movement' BEGIN SELECT RAISE(ABORT, 'forced inventory journal failure'); END"));
    await assert.rejects(recordInventoryMovement(db, context, { productId: product.id, movementType: "opening", quantityDeltaMicros: 2_000_000, unitCostMinor: 4000, idempotencyKey: "rollback-" + suffix }));
    const balances = await db.select().from(inventoryBalances).where(sql`business_id = ${context.businessId} and store_id = ${context.storeId} and product_id = ${product.id}`);
    const movements = await db.select().from(inventoryMovements).where(sql`business_id = ${context.businessId} and store_id = ${context.storeId} and product_id = ${product.id}`);
    assert.equal(balances.length, 0);
    assert.equal(movements.length, 0);
  } finally {
    await close();
  }
});
