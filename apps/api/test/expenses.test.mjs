import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createExpense, ExpenseConflictError, listExpenses } from "../dist/modules/finance/expense.service.js";
import {
  closeStoreDay, getCurrentStoreDay, openStoreDay
} from "../dist/modules/operations/store-day.service.js";
import { expenses } from "../dist/db/schema.js";

test("expenses are immutable, idempotent and reconcile cash payments to the drawer", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `expense-${suffix}@example.test`,
      displayName: "Finance Manager", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Expense Test Mart",
      storeName: "Main Store", storeCode: `E-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    await openStoreDay(db, context, {
      openingCashMinor: 5000, idempotencyKey: `open-${suffix}`
    });

    const cashInput = {
      category: "Utilities", description: "Electricity bill",
      amountMinor: 1000, paymentMethod: "cash",
      idempotencyKey: `expense-cash-${suffix}`
    };
    const cashExpense = await createExpense(db, context, cashInput);
    assert.equal(cashExpense.expense.expenseNumber, "EXP-00000001");
    assert.equal((await createExpense(db, context, cashInput)).replayed, true);
    await assert.rejects(createExpense(db, context, {
      ...cashInput, amountMinor: 1200
    }), ExpenseConflictError);

    await createExpense(db, context, {
      category: "Repairs", description: "Refrigerator service",
      amountMinor: 3000, paymentMethod: "upi",
      idempotencyKey: `expense-upi-${suffix}`
    });
    await assert.rejects(createExpense(db, context, {
      category: "Repairs", description: "Large cash repair",
      amountMinor: 5000, paymentMethod: "cash",
      idempotencyKey: `expense-overdraw-${suffix}`
    }), /cash drawer does not contain enough/);

    assert.equal((await listExpenses(db, context)).length, 2);
    assert.equal((await getCurrentStoreDay(db, context)).expectedCashMinor, 4000);
    const closed = await closeStoreDay(db, context, {
      closingCashCountedMinor: 4000, idempotencyKey: `close-${suffix}`
    });
    assert.equal(closed.session.varianceMinor, 0);
    await assert.rejects(db.run(sql`UPDATE expenses SET amount_minor = 1 WHERE id = ${cashExpense.expense.id}`));
    assert.equal((await db.select().from(expenses)).length, 2);
  } finally {
    await close();
  }
});
