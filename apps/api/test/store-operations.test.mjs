import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import {
  closeStoreDay, getCurrentStoreDay, InsufficientCashDrawerBalanceError,
  openStoreDay, recordCashAdjustment, StoreDayNotOpenError
} from "../dist/modules/operations/store-day.service.js";
import { cashDrawerEvents } from "../dist/db/schema.js";

test("cash drawer adjustments are idempotent, signed and cannot overdraw the drawer", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `cash-${suffix}@example.test`,
      displayName: "Cash Manager", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Cash Test Mart",
      storeName: "Main Store", storeCode: `C-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    await openStoreDay(db, context, {
      openingCashMinor: 5000, idempotencyKey: `open-${suffix}`
    });

    const cashInInput = {
      eventType: "cash_in", amountMinor: 2000,
      idempotencyKey: `cash-in-${suffix}`, note: "Change float"
    };
    const cashIn = await recordCashAdjustment(db, context, cashInInput);
    assert.equal(cashIn.expectedCashMinor, 7000);
    assert.equal((await recordCashAdjustment(db, context, cashInInput)).replayed, true);

    await recordCashAdjustment(db, context, {
      eventType: "cash_out", amountMinor: 1000, idempotencyKey: `cash-out-${suffix}`
    });
    await recordCashAdjustment(db, context, {
      eventType: "cash_drop", amountMinor: 500, idempotencyKey: `cash-drop-${suffix}`
    });
    await recordCashAdjustment(db, context, {
      eventType: "cash_payout", amountMinor: 500, idempotencyKey: `cash-payout-${suffix}`
    });
    await assert.rejects(recordCashAdjustment(db, context, {
      eventType: "cash_out", amountMinor: 6000, idempotencyKey: `overdraw-${suffix}`
    }), InsufficientCashDrawerBalanceError);

    assert.equal((await getCurrentStoreDay(db, context)).expectedCashMinor, 5000);
    const closed = await closeStoreDay(db, context, {
      closingCashCountedMinor: 5000, idempotencyKey: `close-${suffix}`
    });
    assert.equal(closed.session.varianceMinor, 0);
    await assert.rejects(recordCashAdjustment(db, context, {
      eventType: "cash_in", amountMinor: 100, idempotencyKey: `after-close-${suffix}`
    }), StoreDayNotOpenError);
    assert.equal((await db.select().from(cashDrawerEvents)).length, 5);
    await assert.rejects(db.run(sql`DELETE FROM cash_drawer_events WHERE id = ${cashIn.event.id}`));
  } finally {
    await close();
  }
});

test("concurrent cash payouts serialize and never overdraw the store drawer", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `cash-race-${suffix}@example.test`,
      displayName: "Concurrent Cash Manager", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Cash Race Mart",
      storeName: "Main Store", storeCode: `CR-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    await openStoreDay(db, context, {
      openingCashMinor: 5000, idempotencyKey: `race-open-${suffix}`
    });
    const attempts = await Promise.allSettled(Array.from({ length: 10 }, (_, index) =>
      recordCashAdjustment(db, context, {
        eventType: "cash_out", amountMinor: 1000,
        idempotencyKey: `race-cash-out-${suffix}-${index}`
      })
    ));
    const succeeded = attempts.filter((result) => result.status === "fulfilled");
    const failed = attempts.filter((result) => result.status === "rejected");
    assert.equal(succeeded.length, 5);
    assert.equal(failed.length, 5);
    for (const result of failed) assert.ok(result.reason instanceof InsufficientCashDrawerBalanceError);
    assert.equal((await getCurrentStoreDay(db, context)).expectedCashMinor, 0);
    assert.equal((await db.select().from(cashDrawerEvents)).length, 6);
  } finally {
    await close();
  }
});
