import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createExpense } from "../dist/modules/finance/expense.service.js";
import { createProduct, recordInventoryMovement } from "../dist/modules/inventory/inventory.service.js";
import { createSale } from "../dist/modules/sales/sales.service.js";
import { getBusinessIntelligence } from "../dist/modules/reports/reports.service.js";
import { createSaleReturn } from "../dist/modules/sales/sales-return.service.js";
import { stores } from "../dist/db/schema.js";
import { closeStoreDay, openStoreDay } from "../dist/modules/operations/store-day.service.js";
import { getDailySummary, ReportValidationError } from "../dist/modules/reports/reports.service.js";

test("daily store report reconciles expenses and cash drawer for the store-local date", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `report-${suffix}@example.test`,
      displayName: "Report Owner", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Report Test Mart",
      storeName: "Main Store", storeCode: `R-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    const opened = await openStoreDay(db, context, {
      openingCashMinor: 5000, idempotencyKey: `open-${suffix}`
    });
    await createExpense(db, context, {
      category: "Utilities", description: "Power bill",
      amountMinor: 1000, paymentMethod: "cash",
      idempotencyKey: `expense-${suffix}`
    });
    await closeStoreDay(db, context, {
      closingCashCountedMinor: 4000, idempotencyKey: `close-${suffix}`
    });

    const summary = await getDailySummary(db, context, opened.session.businessDate);
    assert.equal(summary.businessDate, opened.session.businessDate);
    assert.equal(summary.salesCount, 0);
    assert.equal(summary.expenseCount, 1);
    assert.equal(summary.expensesTotalMinor, 1000);
    assert.equal(summary.expectedCashMinor, 4000);
    assert.equal(summary.closingCashCountedMinor, 4000);
    assert.equal(summary.cashVarianceMinor, 0);
    assert.equal(summary.expenseBreakdown[0].category, "Utilities");

    const missing = await getDailySummary(db, context, "2026-12-01");
    assert.equal(missing.session, null);
    await assert.rejects(getDailySummary(db, context, "2026-02-31"), ReportValidationError);
  } finally {
    await close();
  }
});


test("business intelligence aggregates authorized stores, estimates margin from sale-time costs and validates ranges", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `bi-${suffix}@example.test`,
      displayName: "BI Owner", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "BI Test Mart",
      storeName: "Main Store", storeCode: `BI-${suffix.slice(0, 5)}`
    });
    const secondStoreId = randomUUID();
    await db.insert(stores).values({
      id: secondStoreId, businessId: workspace.business.id,
      code: `BR-${suffix.slice(0, 5)}`, name: "Branch Store"
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    const secondContext = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: secondStoreId
    });
    const product = await createProduct(db, context, {
      sku: `BI-SKU-${suffix.slice(0, 5)}`, name: "Test Rice",
      baseUnit: "kg", sellingPriceMinor: 500, costPriceMinor: 250, taxRateBps: 0
    });
    const opened = await openStoreDay(db, context, {
      openingCashMinor: 100, idempotencyKey: `bi-open-a-${suffix}`
    });
    await openStoreDay(db, secondContext, {
      openingCashMinor: 100, idempotencyKey: `bi-open-b-${suffix}`
    });
    await recordInventoryMovement(db, context, {
      productId: product.id, movementType: "opening", quantityDeltaMicros: 5_000_000,
      unitCostMinor: 250, idempotencyKey: `bi-stock-a-${suffix}`
    });
    await recordInventoryMovement(db, secondContext, {
      productId: product.id, movementType: "opening", quantityDeltaMicros: 5_000_000,
      unitCostMinor: 250, idempotencyKey: `bi-stock-b-${suffix}`
    });
    await createSale(db, context, {
      idempotencyKey: `bi-sale-a-${suffix}`,
      items: [{ productId: product.id, quantityMicros: 1_000_000 }],
      payments: [{ method: "cash", amountMinor: 500 }]
    });
    const secondSale = await createSale(db, secondContext, {
      idempotencyKey: `bi-sale-b-${suffix}`,
      items: [{ productId: product.id, quantityMicros: 2_000_000 }],
      payments: [{ method: "upi", amountMinor: 1000 }]
    });
    await createSaleReturn(db, secondContext, secondSale.sale.id, {
      idempotencyKey: `bi-return-${suffix}`,
      items: [{ saleItemId: secondSale.items[0].id, quantityMicros: 1_000_000, restock: true }],
      refunds: [{ method: "upi", amountMinor: 500 }]
    });
    await createExpense(db, context, {
      category: "Utilities", description: "BI test expense",
      amountMinor: 50, paymentMethod: "cash", idempotencyKey: `bi-expense-${suffix}`
    });
    const allStores = await getBusinessIntelligence(db, context, {
      from: opened.session.businessDate, to: opened.session.businessDate, scope: "accessible_stores"
    });
    assert.equal(allStores.period.stores.length, 2);
    assert.equal(allStores.sales.transactionCount, 2);
    assert.equal(allStores.sales.netSalesMinor, 1000);
    assert.equal(allStores.sales.averageBasketMinor, 750);
    assert.equal(allStores.profitability.estimatedCogsMinor, 500);
    assert.equal(allStores.profitability.estimatedGrossProfitMinor, 500);
    assert.equal(allStores.profitability.expensesTotalMinor, 50);
    assert.equal(allStores.profitability.estimatedOperatingContributionMinor, 450);
    assert.equal(allStores.inventory.unitsOnHandMicros, 8_000_000);
    assert.equal(allStores.topProducts[0].name, "Test Rice");
    assert.equal(allStores.stores.length, 2);
    const oneStore = await getBusinessIntelligence(db, context, {
      from: opened.session.businessDate, to: opened.session.businessDate, scope: "current_store"
    });
    assert.equal(oneStore.sales.transactionCount, 1);
    assert.equal(oneStore.sales.netSalesMinor, 500);
    assert.equal(allStores.topProducts[0].quantityReturnedMicros, 1_000_000);
    assert.equal(allStores.paymentMix.find((row) => row.method === "upi").refundedMinor, 500);
    await assert.rejects(getBusinessIntelligence(db, context, {
      from: "2026-01-01", to: "2027-02-01"
    }), ReportValidationError);
    await assert.rejects(getBusinessIntelligence(db, { ...context, permissions: [] }, {
      from: opened.session.businessDate, to: opened.session.businessDate
    }), /permission/);
  } finally {
    await close();
  }
});
