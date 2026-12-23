import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createExpense } from "../dist/modules/finance/expense.service.js";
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
