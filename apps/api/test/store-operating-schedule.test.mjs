import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import {
  getStoreOperatingSchedule, setStoreOperatingSchedule, StoreDayValidationError
} from "../dist/modules/operations/store-day.service.js";

test("weekly store schedule requires seven valid local-time entries and supports updates", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `schedule-${suffix}@example.test`,
      displayName: "Schedule Owner", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Schedule Test Mart",
      storeName: "Main Store", storeCode: `W-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    assert.equal((await getStoreOperatingSchedule(db, context)).length, 0);

    const days = Array.from({ length: 7 }, (_, dayOfWeek) => ({
      dayOfWeek, isClosed: dayOfWeek === 0,
      opensAt: dayOfWeek === 0 ? null : "09:00",
      closesAt: dayOfWeek === 0 ? null : "21:00"
    }));
    const saved = await setStoreOperatingSchedule(db, context, days);
    assert.equal(saved.length, 7);
    assert.equal(saved[0].isClosed, true);
    assert.equal(saved[1].opensAt, "09:00");

    const updated = days.map((day) => day.dayOfWeek === 1 ? { ...day, closesAt: "20:30" } : day);
    const savedAgain = await setStoreOperatingSchedule(db, context, updated);
    assert.equal(savedAgain[1].closesAt, "20:30");

    await assert.rejects(setStoreOperatingSchedule(db, context, [
      ...updated.slice(0, 6),
      { dayOfWeek: 6, isClosed: false, opensAt: "21:00", closesAt: "09:00" }
    ]), StoreDayValidationError);
  } finally {
    await close();
  }
});
