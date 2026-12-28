import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { InsufficientStockError, recordInventoryMovement, createProduct } from "../dist/modules/inventory/inventory.service.js";
import { createSale, getSale, listSales, SaleConflictError } from "../dist/modules/sales/sales.service.js";
import { createCustomer, getCustomer, listCustomers } from "../dist/modules/customers/customer.service.js";
import { closeStoreDay, getCurrentStoreDay, openStoreDay, StoreDayConflictError, StoreDayNotOpenError } from "../dist/modules/operations/store-day.service.js";
import { inventoryBalances, inventoryMovements, saleItems, salePayments, sales, stores, journalEntries, journalLines, ledgerAccounts } from "../dist/db/schema.js";

test("checkout prices from the catalogue and atomically records payment and stock", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `cashier-${suffix}@example.test`,
      displayName: "POS Cashier", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Checkout Test Mart",
      storeName: "Main Store", storeCode: `S-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    const opened = await openStoreDay(db, context, {
      openingCashMinor: 10000, idempotencyKey: `open-${suffix}`
    });
    assert.equal(opened.session.businessDate.length, 10);
    assert.equal((await openStoreDay(db, context, {
      openingCashMinor: 10000, idempotencyKey: `open-${suffix}`
    })).replayed, true);
    const product = await createProduct(db, context, {
      sku: `RICE-${suffix.slice(0, 8)}`, name: "Rice 1 kg", baseUnit: "each",
      sellingPriceMinor: 6500, costPriceMinor: 5100, taxRateBps: 500
    });
    await recordInventoryMovement(db, context, {
      productId: product.id, movementType: "opening", quantityDeltaMicros: 5_000_000,
      unitCostMinor: 5100, idempotencyKey: `opening-${suffix}`
    });

    const customer = await createCustomer(db, context, {
      name: "Aarav Sharma", phone: "+91 9876543210",
      email: "aarav@example.test", idempotencyKey: `customer-${suffix}`
    });
    assert.equal((await listCustomers(db, context)).length, 1);

    const saleInput = {
      idempotencyKey: `checkout-${suffix}`,
      customerId: customer.customer.id,
      items: [{ productId: product.id, quantityMicros: 2_000_000, discountMinor: 1000 }],
      payments: [
        { method: "cash", amountMinor: 5000, cashReceivedMinor: 6000 },
        { method: "upi", amountMinor: 7600, reference: "UPI-TEST-001" }
      ]
    };
    const result = await createSale(db, context, saleInput);
    assert.equal(result.replayed, false);
    assert.equal(result.sale.subtotalMinor, 13000);
    assert.equal(result.sale.discountMinor, 1000);
    assert.equal(result.sale.taxMinor, 600);
    assert.equal(result.sale.totalMinor, 12600);
    assert.equal(result.sale.customerId, customer.customer.id);
    assert.equal((await getCustomer(db, context, customer.customer.id)).sales.length, 1);
    assert.match(result.sale.receiptNumber, /^S-\d{8}$/);
    assert.equal(result.items[0].productNameSnapshot, "Rice 1 kg");
    assert.equal(result.payments.length, 2);
    assert.equal(result.payments[0].cashReceivedMinor, 6000);
    assert.equal(result.payments[1].cashReceivedMinor, null);
    assert.equal(result.payments[1].reference, "UPI-TEST-001");
    const journalEntriesAfterSale = await db.select().from(journalEntries);
    const saleJournal = journalEntriesAfterSale.find((entry) => entry.sourceType === "sale" && entry.sourceId === result.sale.id);
    assert.ok(saleJournal);
    const saleJournalLines = await db.select().from(journalLines);
    const saleAccounts = await db.select().from(ledgerAccounts);
    const saleLines = saleJournalLines.filter((line) => line.journalEntryId === saleJournal.id);
    const codeFor = (line) => saleAccounts.find((account) => account.id === line.accountId)?.code;
    assert.equal(saleLines.filter((line) => codeFor(line) === "5000").reduce((sum, line) => sum + line.debitMinor, 0), 10200);
    assert.equal(saleLines.filter((line) => codeFor(line) === "1200").reduce((sum, line) => sum + line.creditMinor, 0), 10200);
    assert.equal(saleLines.reduce((sum, line) => sum + line.debitMinor, 0), saleLines.reduce((sum, line) => sum + line.creditMinor, 0));
    assert.equal((await getCurrentStoreDay(db, context)).expectedCashMinor, 15000);
    assert.equal((await listSales(db, context)).length, 1);
    const receipt = await getSale(db, context, result.sale.id);
    assert.equal(receipt.items.length, 1);
    assert.equal(receipt.payments.length, 2);

    const secondStoreId = randomUUID();
    await db.insert(stores).values({
      id: secondStoreId, businessId: workspace.business.id, code: `SECOND-${suffix.slice(0, 4)}`, name: "Second Store"
    });
    const secondStoreContext = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: secondStoreId
    });
    await assert.rejects(createSale(db, secondStoreContext, saleInput), SaleConflictError);
    assert.equal(await getSale(db, secondStoreContext, result.sale.id), null);
    await assert.rejects(db.insert(salePayments).values({
      id: randomUUID(), businessId: workspace.business.id, storeId: secondStoreId,
      saleId: result.sale.id, method: "cash", amountMinor: 1
    }));
    await assert.rejects(db.insert(saleItems).values({
      id: randomUUID(), businessId: workspace.business.id, storeId: secondStoreId,
      saleId: result.sale.id, productId: product.id, productSkuSnapshot: product.sku,
      productNameSnapshot: product.name, quantityMicros: 1, unitPriceMinor: 1,
      discountMinor: 0, taxRateBps: 0, taxMinor: 0, lineTotalMinor: 1, unitCostMinor: 0
    }));

    await assert.rejects(createSale(db, context, { ...saleInput, idempotencyKey: `short-cash-${suffix}`, payments: [{ method: "cash", amountMinor: 12600, cashReceivedMinor: 12599 }] }));

    const replay = await createSale(db, context, saleInput);
    assert.equal(replay.replayed, true);
    assert.equal(replay.sale.id, result.sale.id);
    assert.equal(replay.sale.receiptNumber, result.sale.receiptNumber);
    assert.equal((await db.select().from(journalEntries)).filter((entry) => entry.sourceType === "sale" && entry.sourceId === result.sale.id).length, 1);

    await assert.rejects(createSale(db, context, {
      ...saleInput,
      items: [{ productId: product.id, quantityMicros: 1_000_000, discountMinor: 0 }]
    }), SaleConflictError);

    await assert.rejects(createSale(db, context, {
      idempotencyKey: `oversell-${suffix}`,
      items: [{ productId: product.id, quantityMicros: 4_000_000 }],
      payments: [{ method: "cash", amountMinor: 27300 }]
    }), InsufficientStockError);

    const [balance] = await db.select().from(inventoryBalances).where(sql`product_id = ${product.id}`);
    assert.equal(balance.quantityMicros, 3_000_000);
    assert.equal((await db.select().from(sales)).length, 1);
    assert.equal((await db.select().from(inventoryMovements)).length, 2);
    assert.equal((await db.select().from(salePayments)).length, 2);
    const closed = await closeStoreDay(db, context, {
      closingCashCountedMinor: 14900, idempotencyKey: `close-${suffix}`
    });
    assert.equal(closed.expectedCashMinor, 15000);
    assert.equal(closed.session.varianceMinor, -100);
    assert.equal((await getCurrentStoreDay(db, context)), null);
    assert.equal((await closeStoreDay(db, context, {
      closingCashCountedMinor: 14900, idempotencyKey: `close-${suffix}`
    })).replayed, true);
    await assert.rejects(openStoreDay(db, context, {
      openingCashMinor: 0, idempotencyKey: `reopen-${suffix}`
    }), StoreDayConflictError);
    await assert.rejects(createSale(db, context, {
      idempotencyKey: `after-close-${suffix}`,
      items: [{ productId: product.id, quantityMicros: 1_000_000 }],
      payments: [{ method: "cash", amountMinor: 6825 }]
    }), StoreDayNotOpenError);
    await assert.rejects(db.run(sql`UPDATE sales SET total_minor = 1 WHERE id = ${result.sale.id}`));
    await assert.rejects(db.run(sql`UPDATE cash_drawer_events SET amount_delta_minor = 1 WHERE session_id = ${closed.session.id}`));
  } finally {
    await close();
  }
});


test("concurrent checkouts cannot oversell or leave partial payment and cash records", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `checkout-race-${suffix}@example.test`,
      displayName: "Concurrent Cashier", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Checkout Race Mart",
      storeName: "Main Store", storeCode: `CR-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    await openStoreDay(db, context, {
      openingCashMinor: 0, idempotencyKey: `race-open-${suffix}`
    });
    const product = await createProduct(db, context, {
      sku: `RACE-${suffix.slice(0, 8)}`, name: "Limited Stock Item",
      baseUnit: "each", sellingPriceMinor: 1000, costPriceMinor: 400, taxRateBps: 0
    });
    await recordInventoryMovement(db, context, {
      productId: product.id, movementType: "opening", quantityDeltaMicros: 5_000_000,
      unitCostMinor: 400, idempotencyKey: `race-stock-${suffix}`
    });

    const attempts = await Promise.allSettled(Array.from({ length: 10 }, (_, index) =>
      createSale(db, context, {
        idempotencyKey: `race-sale-${suffix}-${index}`,
        items: [{ productId: product.id, quantityMicros: 1_000_000 }],
        payments: [{ method: "cash", amountMinor: 1000 }]
      })
    ));
    const succeeded = attempts.filter((result) => result.status === "fulfilled");
    const failed = attempts.filter((result) => result.status === "rejected");
    assert.equal(succeeded.length, 5);
    assert.equal(failed.length, 5);
    for (const result of failed) assert.ok(result.reason instanceof InsufficientStockError);

    const [balance] = await db.select().from(inventoryBalances).where(sql`product_id = ${product.id}`);
    assert.equal(balance.quantityMicros, 0);
    const committedSales = await db.select().from(sales).where(sql`business_id = ${context.businessId}`);
    assert.equal(committedSales.length, 5);
    const committedPayments = await db.select().from(salePayments).where(sql`business_id = ${context.businessId}`);
    assert.equal(committedPayments.length, 5);
    const movements = await db.select().from(inventoryMovements).where(sql`product_id = ${product.id}`);
    assert.equal(movements.length, 6);
    assert.equal(movements.reduce((sum, movement) => sum + movement.quantityDeltaMicros, 0), 0);
    assert.equal((await getCurrentStoreDay(db, context)).expectedCashMinor, 5000);
    assert.equal(new Set(committedSales.map((sale) => sale.receiptNumber)).size, 5);
  } finally {
    await close();
  }
});

test("checkout rolls back sale, stock, payment and journal together when accounting fails", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: "atomic-" + suffix + "@example.test", displayName: "Atomic Cashier", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Atomic Mart", storeName: "Main", storeCode: "AT-" + suffix.slice(0, 5) });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    await openStoreDay(db, context, { openingCashMinor: 0, idempotencyKey: "atomic-open-" + suffix });
    const product = await createProduct(db, context, { sku: "AT-" + suffix.slice(0, 8), name: "Atomic Item", baseUnit: "each", sellingPriceMinor: 1000, costPriceMinor: 400, taxRateBps: 0 });
    await recordInventoryMovement(db, context, { productId: product.id, movementType: "opening", quantityDeltaMicros: 1000000, unitCostMinor: 400, idempotencyKey: "atomic-stock-" + suffix });
    await db.run(sql.raw("CREATE TRIGGER reject_test_sale_journal BEFORE INSERT ON journal_entries WHEN NEW.source_type = 'sale' BEGIN SELECT RAISE(ABORT, 'forced accounting failure'); END"));
    await assert.rejects(createSale(db, context, { idempotencyKey: "atomic-sale-" + suffix, items: [{ productId: product.id, quantityMicros: 1000000 }], payments: [{ method: "cash", amountMinor: 1000 }] }));
    const balances = await db.select().from(inventoryBalances);
    assert.equal(balances.find((row) => row.productId === product.id).quantityMicros, 1000000);
    assert.equal((await db.select().from(sales)).length, 0);
    assert.equal((await db.select().from(salePayments)).length, 0);
    assert.equal((await db.select().from(inventoryMovements)).filter((row) => row.movementType === "sale").length, 0);
  } finally { await close(); }
});
