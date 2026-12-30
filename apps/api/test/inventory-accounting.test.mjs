import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createProduct, recordInventoryMovement, importProductsWithOpeningStock } from "../dist/modules/inventory/inventory.service.js";
import { startInventoryCount, recordInventoryCountItem, completeInventoryCount } from "../dist/modules/inventory/inventory-count.service.js";
import { createSupplier, receiveGoods } from "../dist/modules/purchasing/purchasing.service.js";
import { createSupplierInvoice } from "../dist/modules/purchasing/supplier-payables.service.js";
import { reverseJournalEntry, getTrialBalance } from "../dist/modules/finance/accounting.service.js";
import { journalEntries, journalLines, inventoryBalances, inventoryMovements, ledgerAccounts, products, productCategories } from "../dist/db/schema.js";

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
    await assert.rejects(createSupplierInvoice(db, context, { supplierId: supplier.id, invoiceNumber: "UNLINKED-" + suffix.slice(0, 8), totalMinor: 30000, idempotencyKey: "unlinked-" + suffix }));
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
    const accountRows = await db.select().from(ledgerAccounts);
    const accountCodes = new Map(accountRows.map(account => [account.id, account.code]));
    const linesFor = (sourceType) => {
      const entry = entries.find(row => row.sourceType === sourceType);
      assert.ok(entry, "missing " + sourceType + " journal");
      return lines.filter(line => line.journalEntryId === entry.id).map(line => ({
        code: accountCodes.get(line.accountId), debit: line.debitMinor, credit: line.creditMinor
      }));
    };
    assert.deepEqual(linesFor("goods_receipt").sort((a,b) => a.code.localeCompare(b.code)), [
      { code: "1200", debit: 30000, credit: 0 }, { code: "2010", debit: 0, credit: 30000 }
    ]);
    assert.deepEqual(linesFor("supplier_invoice").sort((a,b) => a.code.localeCompare(b.code)), [
      { code: "2000", debit: 0, credit: 31000 }, { code: "2010", debit: 30000, credit: 0 }, { code: "5100", debit: 1000, credit: 0 }
    ]);
    assert.ok(linesFor("inventory_count").some(line => line.code === "5050" && line.debit === 5000));
    const balance = await db.select().from(inventoryBalances).where(sql`business_id = ${context.businessId} and store_id = ${context.storeId} and product_id = ${product.id}`);
    assert.equal(balance[0].quantityMicros, 13_000_000);
    assert.equal((await db.select().from(inventoryMovements)).length, 4);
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


test("opening-stock adjustment notes post to Opening Balance Equity while ordinary adjustments remain count variance", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: "opening-adjustment-" + suffix + "@example.test", displayName: "Opening Adjustment Tester", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Opening Adjustment Mart", storeName: "Main Store", storeCode: "OA-" + suffix.slice(0, 6) });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    const product = await createProduct(db, context, { sku: "OA-" + suffix.slice(0, 8), name: "Initial stock item", baseUnit: "each", sellingPriceMinor: 1000, costPriceMinor: 5000 });

    const opening = await recordInventoryMovement(db, context, {
      productId: product.id, movementType: "adjustment", quantityDeltaMicros: 2_000_000,
      unitCostMinor: 5000, idempotencyKey: "opening-adjustment-" + suffix, note: "Opening stock entry"
    });
    const regular = await recordInventoryMovement(db, context, {
      productId: product.id, movementType: "adjustment", quantityDeltaMicros: 1_000_000,
      unitCostMinor: 5000, idempotencyKey: "regular-adjustment-" + suffix, note: "Physical recount correction"
    });
    const entries = await db.select().from(journalEntries);
    const lines = await db.select().from(journalLines);
    const accounts = await db.select().from(ledgerAccounts);
    const codeById = new Map(accounts.map(account => [account.id, account.code]));
    const journalLinesFor = (sourceId) => {
      const entry = entries.find(row => row.sourceId === sourceId && row.sourceType === "inventory_movement");
      assert.ok(entry);
      return lines.filter(line => line.journalEntryId === entry.id).map(line => ({
        code: codeById.get(line.accountId), debit: line.debitMinor, credit: line.creditMinor
      }));
    };
    assert.deepEqual(journalLinesFor(opening.movement.id).sort((a,b) => a.code.localeCompare(b.code)), [
      { code: "1200", debit: 10000, credit: 0 }, { code: "3005", debit: 0, credit: 10000 }
    ]);
    assert.deepEqual(journalLinesFor(regular.movement.id).sort((a,b) => a.code.localeCompare(b.code)), [
      { code: "1200", debit: 5000, credit: 0 }, { code: "5050", debit: 0, credit: 5000 }
    ]);

    const openingEntry = entries.find(row => row.sourceId === opening.movement.id && row.sourceType === "inventory_movement");
    const reversal = await reverseJournalEntry(db, context, openingEntry.id);
    assert.equal(reversal.entry.reversalOfId, openingEntry.id);
    const afterEntries = await db.select().from(journalEntries);
    const afterLines = await db.select().from(journalLines);
    for (const entry of afterEntries) {
      const entryLines = afterLines.filter(line => line.journalEntryId === entry.id);
      assert.equal(entryLines.reduce((sum, line) => sum + BigInt(line.debitMinor), 0n), entryLines.reduce((sum, line) => sum + BigInt(line.creditMinor), 0n));
    }
  } finally {
    await close();
  }
});


test("CSV import keeps each product and opening journal atomic without nested transaction helpers", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: "csv-atomic-" + suffix + "@example.test", displayName: "CSV Atomic Tester", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "CSV Atomic Mart", storeName: "Main Store", storeCode: "CA-" + suffix.slice(0, 6) });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    await db.run(sql.raw("CREATE TRIGGER reject_csv_import_journal BEFORE INSERT ON journal_entries WHEN NEW.source_type = 'inventory_movement' BEGIN SELECT RAISE(ABORT, 'forced CSV journal failure'); END"));
    const result = await importProductsWithOpeningStock(db, context, [{
      sku: "CSV-ATOMIC-" + suffix.slice(0, 8), name: "Atomic imported item", baseUnit: "each",
      sellingPriceMinor: 1000, costPriceMinor: 500, openingStockMicros: 1_000_000,
      categoryName: "  Fresh Produce  ", sourceRow: 2
    }]);
    assert.equal(result.created, 0);
    assert.equal(result.failed, 1);
    assert.match(result.results[0].message, /forced CSV journal failure/);
    assert.equal((await db.select().from(products)).length, 0);
    assert.equal((await db.select().from(inventoryMovements)).length, 0);
    assert.equal((await db.select().from(inventoryBalances)).length, 0);
    const categories = await db.select().from(productCategories);
    assert.equal(categories.filter(category => category.name === "Fresh Produce").length, 1);
  } finally {
    await close();
  }
});

test("CSV bulk import creates opening stock and posts Inventory Asset against Opening Balance Equity", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: "csv-import-" + suffix + "@example.test", displayName: "CSV Import Tester", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "CSV Import Mart", storeName: "Main Store", storeCode: "CI-" + suffix.slice(0, 6) });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    let batchCalls = 0;
    const originalBatch = db.$client.batch.bind(db.$client);
    db.$client.batch = (...args) => { batchCalls += 1; return originalBatch(...args); };
    const result = await importProductsWithOpeningStock(db, context, [
      { sku: "CSV-" + suffix.slice(0, 8), name: "Imported Rice", barcode: "8901234567890", baseUnit: "PCS", sellingPriceMinor: 6000, costPriceMinor: 4850, openingStockMicros: 25_000_000, categoryName: " Fresh Produce ", sourceRow: 2 },
      { sku: "CSV-" + suffix.slice(0, 8), name: "Duplicate SKU", baseUnit: "each", sellingPriceMinor: 1000, costPriceMinor: 500, openingStockMicros: 0, categoryName: "fresh produce", sourceRow: 3 },
      { sku: "CSV-SECOND-" + suffix.slice(0, 5), name: "Imported Lentils", baseUnit: "pieces", sellingPriceMinor: 1200, costPriceMinor: 700, openingStockMicros: 0, categoryName: "FRESH PRODUCE", sourceRow: 4 },
      { sku: "CSV-THIRD-" + suffix.slice(0, 5), name: "Imported Flour", baseUnit: "pieces", sellingPriceMinor: 1800, costPriceMinor: 1100, openingStockMicros: 0, categoryName: "fresh produce", sourceRow: 5 },
      { sku: "CSV-FOURTH-" + suffix.slice(0, 5), name: "Duplicate barcode", barcode: "8901234567890", baseUnit: "each", sellingPriceMinor: 900, costPriceMinor: 450, openingStockMicros: 0, categoryName: "fresh produce", sourceRow: 6 }
    ]);
    assert.equal(batchCalls, 1, "all valid rows must use one atomic libSQL batch");
    assert.equal(result.created, 3);
    assert.equal(result.skipped, 2);
    assert.equal(result.failed, 0);
    const importedProducts = await db.select().from(products);
    assert.equal(importedProducts.length, 3);
    assert.ok(importedProducts.every(product => product.baseUnit === "each"));
    assert.equal(importedProducts[0].categoryId, importedProducts[1].categoryId);
    const importedCategories = await db.select().from(productCategories);
    assert.equal(importedCategories.filter(category => category.name.toLowerCase() === "fresh produce").length, 1);
    const entries = await db.select().from(journalEntries);
    const lines = await db.select().from(journalLines);
    const accounts = await db.select().from(ledgerAccounts);
    const codeById = new Map(accounts.map(account => [account.id, account.code]));
    const entry = entries.find(row => row.sourceType === "inventory_movement");
    assert.ok(entry);
    const posted = lines.filter(line => line.journalEntryId === entry.id).map(line => ({
      code: codeById.get(line.accountId), debit: line.debitMinor, credit: line.creditMinor
    })).sort((a,b) => a.code.localeCompare(b.code));
    assert.deepEqual(posted, [
      { code: "1200", debit: 121250, credit: 0 },
      { code: "3005", debit: 0, credit: 121250 }
    ]);
    const movements = await db.select().from(inventoryMovements);
    assert.equal(movements.length, 1);
    const balances = await db.select().from(inventoryBalances);
    assert.equal(balances[0].quantityMicros, 25_000_000);
    for (const journal of entries) {
      const journalLinesForEntry = lines.filter(line => line.journalEntryId === journal.id);
      assert.equal(journalLinesForEntry.reduce((n,line)=>n+BigInt(line.debitMinor),0n),journalLinesForEntry.reduce((n,line)=>n+BigInt(line.creditMinor),0n));
    }
    const trialBalance = await getTrialBalance(db, context, new Date().toISOString().slice(0, 10));
    assert.equal(trialBalance.totalDebitsMinor, trialBalance.totalCreditsMinor);
  } finally {
    await close();
  }
});
