import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createProduct, recordInventoryMovement } from "../dist/modules/inventory/inventory.service.js";
import { createSale } from "../dist/modules/sales/sales.service.js";
import {
  createSaleReturn, createSaleVoid, SaleReturnConflictError, SaleReturnValidationError
} from "../dist/modules/sales/sales-return.service.js";
import { getCurrentStoreDay, openStoreDay } from "../dist/modules/operations/store-day.service.js";
import {
  inventoryBalances, inventoryMovements, saleRefunds, saleReturnItems, saleReturns, sales, journalEntries, journalLines, ledgerAccounts
} from "../dist/db/schema.js";

test("partial sale returns cap returned quantity and refund only the original line value", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `returns-${suffix}@example.test`,
      displayName: "Returns Manager", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Returns Test Mart",
      storeName: "Main Store", storeCode: `R-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    await openStoreDay(db, context, {
      openingCashMinor: 0, idempotencyKey: `open-${suffix}`
    });
    const product = await createProduct(db, context, {
      sku: `ITEM-${suffix.slice(0, 8)}`, name: "Packaged Item", baseUnit: "each",
      sellingPriceMinor: 6500, costPriceMinor: 5100, taxRateBps: 500
    });
    await recordInventoryMovement(db, context, {
      productId: product.id, movementType: "opening", quantityDeltaMicros: 5_000_000,
      unitCostMinor: 5100, idempotencyKey: `opening-${suffix}`
    });
    const sale = await createSale(db, context, {
      idempotencyKey: `sale-${suffix}`,
      items: [{ productId: product.id, quantityMicros: 2_000_000, discountMinor: 1000 }],
      payments: [{ method: "cash", amountMinor: 12600 }]
    });
    const saleItemId = sale.items[0].id;

    const firstReturnInput = {
      idempotencyKey: `return-one-${suffix}`,
      reason: "Customer changed mind",
      items: [{ saleItemId, quantityMicros: 1_000_000, restock: true }],
      refunds: [{ method: "cash", amountMinor: 6300 }]
    };
    const firstReturn = await createSaleReturn(db, context, sale.sale.id, firstReturnInput);
    assert.equal(firstReturn.return.refundTotalMinor, 6300);
    assert.equal(firstReturn.items[0].restock, true);
    const returnJournalEntries = await db.select().from(journalEntries);
    const firstReturnJournal = returnJournalEntries.find((entry) => entry.sourceType === "sale_return" && entry.sourceId === firstReturn.return.id);
    const allJournalLines = await db.select().from(journalLines);
    const accounts = await db.select().from(ledgerAccounts);
    const codeFor = (line) => accounts.find((account) => account.id === line.accountId)?.code;
    const firstReturnLines = allJournalLines.filter((line) => line.journalEntryId === firstReturnJournal.id);
    assert.equal(firstReturnLines.filter((line) => codeFor(line) === "1200").reduce((sum, line) => sum + line.debitMinor, 0), 5100);
    assert.equal(firstReturnLines.filter((line) => codeFor(line) === "5000").reduce((sum, line) => sum + line.creditMinor, 0), 5100);
    const replay = await createSaleReturn(db, context, sale.sale.id, firstReturnInput);
    assert.equal(replay.replayed, true);
    assert.equal(replay.return.id, firstReturn.return.id);

    await assert.rejects(createSaleReturn(db, context, sale.sale.id, {
      idempotencyKey: `over-return-${suffix}`,
      items: [{ saleItemId, quantityMicros: 2_000_000, restock: true }],
      refunds: [{ method: "cash", amountMinor: 12600 }]
    }), SaleReturnConflictError);

    const finalReturn = await createSaleReturn(db, context, sale.sale.id, {
      idempotencyKey: `return-two-${suffix}`,
      items: [{ saleItemId, quantityMicros: 1_000_000, restock: false }],
      refunds: [{ method: "upi", amountMinor: 6300, reference: "REFUND-TEST-001" }]
    });
    assert.equal(finalReturn.return.refundTotalMinor, 6300);
    assert.equal(finalReturn.items[0].restock, false);
    const secondReturnJournal = (await db.select().from(journalEntries)).find((entry) => entry.sourceType === "sale_return" && entry.sourceId === finalReturn.return.id);
    const secondReturnLines = (await db.select().from(journalLines)).filter((line) => line.journalEntryId === secondReturnJournal.id);
    assert.equal(secondReturnLines.some((line) => ["1200", "5000"].includes(codeFor(line))), false);

    const [balance] = await db.select().from(inventoryBalances).where(sql`product_id = ${product.id}`);
    assert.equal(balance.quantityMicros, 4_000_000);
    assert.equal((await db.select().from(saleReturns)).length, 2);
    assert.equal((await db.select().from(saleReturnItems)).length, 2);
    assert.equal((await db.select().from(saleRefunds)).length, 2);
    assert.equal((await db.select().from(inventoryMovements)).length, 3);
    assert.equal((await getCurrentStoreDay(db, context)).expectedCashMinor, 6300);
    await assert.rejects(db.run(sql`UPDATE sale_returns SET refund_total_minor = 1 WHERE id = ${firstReturn.return.id}`));
  } finally {
    await close();
  }
});

test("sale void reverses all original items and payments as an immutable idempotent event", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: `void-${suffix}@example.test`, displayName: "Void Manager", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Void Test Mart", storeName: "Main Store", storeCode: `V-${suffix.slice(0, 6)}` });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    await openStoreDay(db, context, { openingCashMinor: 0, idempotencyKey: `void-open-${suffix}` });
    const product = await createProduct(db, context, { sku: `VOID-${suffix.slice(0, 8)}`, name: "Voidable Item", baseUnit: "each", sellingPriceMinor: 6500, costPriceMinor: 5100, taxRateBps: 500 });
    await recordInventoryMovement(db, context, { productId: product.id, movementType: "opening", quantityDeltaMicros: 5_000_000, unitCostMinor: 5100, idempotencyKey: `void-stock-${suffix}` });
    const sale = await createSale(db, context, { idempotencyKey: `void-sale-${suffix}`, items: [{ productId: product.id, quantityMicros: 2_000_000, discountMinor: 1000 }], payments: [{ method: "cash", amountMinor: 12600 }] });
    const input = { idempotencyKey: `void-once-${suffix}`, reason: "Duplicate checkout", refunds: [{ method: "cash", amountMinor: 12600 }] };
    await assert.rejects(createSaleVoid(db, context, sale.sale.id, {
      ...input, idempotencyKey: `void-wrong-tender-${suffix}`,
      refunds: [{ method: "upi", amountMinor: 12600 }]
    }), SaleReturnValidationError);
    const voided = await createSaleVoid(db, context, sale.sale.id, input);
    assert.equal(voided.return.returnType, "void");
    assert.match(voided.return.returnNumber, /^V-/);
    assert.equal(voided.return.refundTotalMinor, sale.sale.totalMinor);
    assert.equal(voided.items.length, 1);
    assert.equal(voided.items[0].quantityMicros, 2_000_000);
    assert.equal(voided.items[0].restock, true);
    const voidJournal = (await db.select().from(journalEntries)).find((entry) => entry.sourceType === "sale_void" && entry.sourceId === voided.return.id);
    const voidLines = (await db.select().from(journalLines)).filter((line) => line.journalEntryId === voidJournal.id);
    const voidAccounts = await db.select().from(ledgerAccounts);
    const voidCodeFor = (line) => voidAccounts.find((account) => account.id === line.accountId)?.code;
    assert.equal(voidLines.filter((line) => voidCodeFor(line) === "1200").reduce((sum, line) => sum + line.debitMinor, 0), 10200);
    assert.equal(voidLines.filter((line) => voidCodeFor(line) === "5000").reduce((sum, line) => sum + line.creditMinor, 0), 10200);
    assert.equal((await createSaleVoid(db, context, sale.sale.id, input)).replayed, true);
    await assert.rejects(createSaleVoid(db, context, sale.sale.id, { ...input, idempotencyKey: `void-again-${suffix}` }), SaleReturnConflictError);
    await assert.rejects(createSaleReturn(db, context, sale.sale.id, { idempotencyKey: `return-after-void-${suffix}`, items: [{ saleItemId: sale.items[0].id, quantityMicros: 1_000_000, restock: true }], refunds: [{ method: "cash", amountMinor: 6300 }] }), SaleReturnConflictError);
    const [balance] = await db.select().from(inventoryBalances).where(sql`product_id = ${product.id}`);
    assert.equal(balance.quantityMicros, 5_000_000);
    assert.equal((await db.select().from(sales).where(sql`id = ${sale.sale.id}`)).length, 1);
    assert.equal((await db.select().from(saleReturns).where(sql`sale_id = ${sale.sale.id}`)).length, 1);
    assert.equal((await db.select().from(saleRefunds).where(sql`return_id = ${voided.return.id}`)).length, 1);
    assert.equal((await db.select().from(inventoryMovements).where(sql`product_id = ${product.id}`)).length, 3);
    assert.equal((await getCurrentStoreDay(db, context)).expectedCashMinor, 0);
  } finally { await close(); }
});

test("a sale with a partial return cannot later be fully voided", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: `partial-void-${suffix}@example.test`, displayName: "Return Manager", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Partial Void Mart", storeName: "Main Store", storeCode: `PV-${suffix.slice(0, 6)}` });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    await openStoreDay(db, context, { openingCashMinor: 0, idempotencyKey: `pv-open-${suffix}` });
    const product = await createProduct(db, context, { sku: `PV-${suffix.slice(0, 8)}`, name: "Partially Returned Item", baseUnit: "each", sellingPriceMinor: 6500, costPriceMinor: 4000, taxRateBps: 0 });
    await recordInventoryMovement(db, context, { productId: product.id, movementType: "opening", quantityDeltaMicros: 2_000_000, unitCostMinor: 4000, idempotencyKey: `pv-stock-${suffix}` });
    const sale = await createSale(db, context, { idempotencyKey: `pv-sale-${suffix}`, items: [{ productId: product.id, quantityMicros: 1_000_000 }], payments: [{ method: "cash", amountMinor: 6500 }] });
    await createSaleReturn(db, context, sale.sale.id, {
      idempotencyKey: `pv-return-${suffix}`,
      items: [{ saleItemId: sale.items[0].id, quantityMicros: 500_000, restock: true }],
      refunds: [{ method: "cash", amountMinor: 3250 }]
    });
    await assert.rejects(createSaleVoid(db, context, sale.sale.id, {
      idempotencyKey: `pv-void-${suffix}`,
      refunds: [{ method: "cash", amountMinor: 6500 }]
    }), SaleReturnConflictError);
    const [balance] = await db.select().from(inventoryBalances).where(sql`product_id = ${product.id}`);
    assert.equal(balance.quantityMicros, 1_500_000);
    assert.equal((await db.select().from(saleReturns).where(sql`sale_id = ${sale.sale.id}`)).length, 1);
  } finally { await close(); }
});

test("return and void roll back stock restoration, refunds and journals together on accounting failure", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: "atomic-return-" + suffix + "@example.test", displayName: "Atomic Returns", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Atomic Returns Mart", storeName: "Main", storeCode: "AR-" + suffix.slice(0, 5) });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    await openStoreDay(db, context, { openingCashMinor: 0, idempotencyKey: "atomic-return-open-" + suffix });
    const product = await createProduct(db, context, { sku: "AR-" + suffix.slice(0, 8), name: "Atomic Return Item", baseUnit: "each", sellingPriceMinor: 1000, costPriceMinor: 400, taxRateBps: 0 });
    await recordInventoryMovement(db, context, { productId: product.id, movementType: "opening", quantityDeltaMicros: 3000000, unitCostMinor: 400, idempotencyKey: "atomic-return-stock-" + suffix });
    const returnSale = await createSale(db, context, { idempotencyKey: "atomic-return-sale-" + suffix, items: [{ productId: product.id, quantityMicros: 1000000 }], payments: [{ method: "cash", amountMinor: 1000 }] });
    const voidSale = await createSale(db, context, { idempotencyKey: "atomic-void-sale-" + suffix, items: [{ productId: product.id, quantityMicros: 1000000 }], payments: [{ method: "cash", amountMinor: 1000 }] });
    const q = String.fromCharCode(39);
    const trigger = "CREATE TRIGGER reject_test_return_journal BEFORE INSERT ON journal_entries WHEN NEW.source_type IN (" + q + "sale_return" + q + ", " + q + "sale_void" + q + ") BEGIN SELECT RAISE(ABORT, " + q + "forced accounting failure" + q + "); END";
    await db.run(sql.raw(trigger));
    await assert.rejects(createSaleReturn(db, context, returnSale.sale.id, { idempotencyKey: "atomic-return-" + suffix, items: [{ saleItemId: returnSale.items[0].id, quantityMicros: 1000000, restock: true }], refunds: [{ method: "cash", amountMinor: 1000 }] }));
    await assert.rejects(createSaleVoid(db, context, voidSale.sale.id, { idempotencyKey: "atomic-void-" + suffix, refunds: [{ method: "cash", amountMinor: 1000 }] }));
    const balances = await db.select().from(inventoryBalances);
    assert.equal(balances.find((row) => row.productId === product.id).quantityMicros, 1000000);
    assert.equal((await db.select().from(saleReturns)).length, 0);
    assert.equal((await db.select().from(saleRefunds)).length, 0);
    assert.equal((await db.select().from(inventoryMovements)).filter((row) => row.movementType === "customer_return").length, 0);
    assert.equal((await db.select().from(journalEntries)).filter((entry) => entry.sourceType === "sale_return" || entry.sourceType === "sale_void").length, 0);
  } finally { await close(); }
});
