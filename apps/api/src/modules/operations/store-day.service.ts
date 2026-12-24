import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import {
  auditEvents, cashDrawerEvents, storeDaySessions, storeOperatingSchedules, stores
} from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import { withSqliteWriteRetry, withStoreWriteLock } from "../../db/sqlite-retry.js";
import { postJournalEntryInTransaction } from "../finance/accounting.service.js";
import type { RetailBusinessContext } from "../inventory/inventory.service.js";

export class StoreDayValidationError extends Error {
  constructor(message: string) { super(message); this.name = "StoreDayValidationError"; }
}
export class StoreDayConflictError extends Error {
  constructor(message: string) { super(message); this.name = "StoreDayConflictError"; }
}
export class StoreDayNotOpenError extends Error {
  constructor() { super("The store day is not open. Open the store day before processing this transaction."); this.name = "StoreDayNotOpenError"; }
}
export class InsufficientCashDrawerBalanceError extends Error {
  constructor() { super("The cash drawer does not contain enough recorded cash for this cash refund."); this.name = "InsufficientCashDrawerBalanceError"; }
}

function localBusinessDate(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function cashBalance(tx: any, context: RetailBusinessContext, sessionId: string) {
  const events = await tx.select({ amountDeltaMinor: cashDrawerEvents.amountDeltaMinor })
    .from(cashDrawerEvents).where(and(
      eq(cashDrawerEvents.businessId, context.businessId),
      eq(cashDrawerEvents.storeId, context.storeId!),
      eq(cashDrawerEvents.sessionId, sessionId)
    ));
  return events.reduce((sum: number, event: { amountDeltaMinor: number }) => sum + event.amountDeltaMinor, 0);
}

export async function findOpenStoreDay(tx: any, context: RetailBusinessContext) {
  if (!context.storeId) return null;
  const [session] = await tx.select().from(storeDaySessions).where(and(
    eq(storeDaySessions.businessId, context.businessId),
    eq(storeDaySessions.storeId, context.storeId),
    eq(storeDaySessions.status, "open")
  )).limit(1);
  return session ?? null;
}

export async function recordCashDrawerEventInTransaction(tx: any, context: RetailBusinessContext, sessionId: string, input: {
  eventType: "cash_sale" | "cash_refund" | "cash_in" | "cash_out" | "cash_drop" | "cash_payout";
  amountDeltaMinor: number; idempotencyKey: string; referenceType?: string | null;
  referenceId?: string | null; note?: string | null; occurredAt?: Date;
}) {
  const session = await findOpenStoreDay(tx, context);
  if (!session || session.id !== sessionId) throw new StoreDayNotOpenError();
  if (!Number.isSafeInteger(input.amountDeltaMinor) || input.amountDeltaMinor === 0) {
    throw new StoreDayValidationError("Cash drawer delta must be a non-zero integer in paise.");
  }
  const currentBalance = await cashBalance(tx, context, sessionId);
  if (currentBalance + input.amountDeltaMinor < 0) throw new InsufficientCashDrawerBalanceError();
  const [event] = await tx.insert(cashDrawerEvents).values({
    id: randomUUID(), businessId: context.businessId, storeId: context.storeId!,
    sessionId, eventType: input.eventType, amountDeltaMinor: input.amountDeltaMinor,
    idempotencyKey: input.idempotencyKey, referenceType: input.referenceType ?? null,
    referenceId: input.referenceId ?? null, actorUserId: context.userId,
    note: input.note?.trim() || null, occurredAt: input.occurredAt ?? new Date()
  }).returning();
  return event;
}

export async function openStoreDay(db: any, context: RetailBusinessContext, input: {
  openingCashMinor: number; idempotencyKey: string; note?: string | null; now?: Date;
}) {
  assertPermission(context, "stores.manage");
  const storeId = context.storeId;
  if (!storeId) throw new StoreDayValidationError("A store-scoped business context is required.");
  if (!Number.isSafeInteger(input.openingCashMinor) || input.openingCashMinor < 0) {
    throw new StoreDayValidationError("Opening cash must be a non-negative integer in paise.");
  }
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey || idempotencyKey.length > 160) {
    throw new StoreDayValidationError("An idempotency key of 1 to 160 characters is required.");
  }
  const note = input.note?.trim() || null;
  if (note && note.length > 500) throw new StoreDayValidationError("Store opening note is too long.");

  return withStoreWriteLock(storeId, () => withSqliteWriteRetry<any>(() => db.transaction(async (tx: any) => {
    const [existingByKey] = await tx.select().from(storeDaySessions).where(and(
      eq(storeDaySessions.businessId, context.businessId),
      eq(storeDaySessions.openIdempotencyKey, idempotencyKey)
    )).limit(1);
    if (existingByKey) {
      if (existingByKey.storeId !== storeId || existingByKey.openingCashMinor !== input.openingCashMinor || existingByKey.note !== note) {
        throw new StoreDayConflictError("The opening idempotency key was already used for a different request.");
      }
      return { session: existingByKey, expectedCashMinor: await cashBalance(tx, context, existingByKey.id), replayed: true };
    }

    const [store] = await tx.select({ id: stores.id, timeZone: stores.timeZone }).from(stores).where(and(
      eq(stores.id, storeId), eq(stores.businessId, context.businessId), eq(stores.isActive, true)
    )).limit(1);
    if (!store) throw new StoreDayValidationError("The selected store is not active in this business.");
    const now = input.now ?? new Date();
    const businessDate = localBusinessDate(now, store.timeZone);

    const [sameDate] = await tx.select().from(storeDaySessions).where(and(
      eq(storeDaySessions.businessId, context.businessId),
      eq(storeDaySessions.storeId, storeId),
      eq(storeDaySessions.businessDate, businessDate)
    )).limit(1);
    if (sameDate) throw new StoreDayConflictError("A store-day session already exists for this local business date.");

    const activeSession = await findOpenStoreDay(tx, context);
    if (activeSession) throw new StoreDayConflictError("This store already has an open day session.");

    const sessionId = randomUUID();
    const [session] = await tx.insert(storeDaySessions).values({
      id: sessionId, businessId: context.businessId, storeId, businessDate,
      status: "open", openedByUserId: context.userId, openedAt: now,
      openingCashMinor: input.openingCashMinor, openIdempotencyKey: idempotencyKey, note
    }).returning();

    if (input.openingCashMinor > 0) {
      await tx.insert(cashDrawerEvents).values({
        id: randomUUID(), businessId: context.businessId, storeId, sessionId,
        eventType: "opening_float", amountDeltaMinor: input.openingCashMinor,
        idempotencyKey: `session:${sessionId}:opening_float`,
        referenceType: "store_day_session", referenceId: sessionId,
        actorUserId: context.userId, occurredAt: now
      });
    }
    if (input.openingCashMinor > 0) {
      await postJournalEntryInTransaction(tx, context, {
        idempotencyKey: `store-day-opening:${sessionId}`, description: `Opening cash float ${businessDate}`,
        sourceType: "store_day_opening", sourceId: sessionId,
        lines: [
          { accountCode: "1000", debitMinor: input.openingCashMinor },
          { accountCode: "3100", creditMinor: input.openingCashMinor }
        ]
      });
    }
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "store_day.opened", entityType: "store_day_session", entityId: sessionId,
      metadata: { businessDate, openingCashMinor: input.openingCashMinor }
    });
    return { session, expectedCashMinor: input.openingCashMinor, replayed: false };
  }, { behavior: "immediate" })));
}

export async function closeStoreDay(db: any, context: RetailBusinessContext, input: {
  closingCashCountedMinor: number; idempotencyKey: string; note?: string | null; now?: Date;
}) {
  assertPermission(context, "stores.manage");
  const storeId = context.storeId;
  if (!storeId) throw new StoreDayValidationError("A store-scoped business context is required.");
  if (!Number.isSafeInteger(input.closingCashCountedMinor) || input.closingCashCountedMinor < 0) {
    throw new StoreDayValidationError("Closing cash count must be a non-negative integer in paise.");
  }
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey || idempotencyKey.length > 160) {
    throw new StoreDayValidationError("An idempotency key of 1 to 160 characters is required.");
  }
  const note = input.note?.trim() || null;
  if (note && note.length > 500) throw new StoreDayValidationError("Store closing note is too long.");

  return withStoreWriteLock(storeId, () => withSqliteWriteRetry<any>(() => db.transaction(async (tx: any) => {
    const [existingByKey] = await tx.select().from(storeDaySessions).where(and(
      eq(storeDaySessions.businessId, context.businessId),
      eq(storeDaySessions.closeIdempotencyKey, idempotencyKey)
    )).limit(1);
    if (existingByKey) {
      if (existingByKey.storeId !== storeId || existingByKey.closingCashCountedMinor !== input.closingCashCountedMinor || (note !== null && existingByKey.note !== note)) {
        throw new StoreDayConflictError("The closing idempotency key was already used for a different request.");
      }
      return { session: existingByKey, expectedCashMinor: existingByKey.expectedCashMinor, replayed: true };
    }

    const session = await findOpenStoreDay(tx, context);
    if (!session) throw new StoreDayNotOpenError();
    const expectedCashMinor = await cashBalance(tx, context, session.id);
    if (!Number.isSafeInteger(expectedCashMinor) || expectedCashMinor < 0) {
      throw new StoreDayConflictError("The cash drawer ledger is inconsistent and cannot be closed.");
    }
    const now = input.now ?? new Date();
    const varianceMinor = input.closingCashCountedMinor - expectedCashMinor;
    const [closed] = await tx.update(storeDaySessions).set({
      status: "closed", closedByUserId: context.userId, closedAt: now,
      closingCashCountedMinor: input.closingCashCountedMinor,
      expectedCashMinor, varianceMinor, closeIdempotencyKey: idempotencyKey,
      note: note ?? session.note, updatedAt: now
    }).where(and(
      eq(storeDaySessions.id, session.id),
      eq(storeDaySessions.businessId, context.businessId),
      eq(storeDaySessions.storeId, storeId),
      eq(storeDaySessions.status, "open")
    )).returning();
    if (!closed) throw new StoreDayConflictError("The store day was closed by another request.");
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "store_day.closed", entityType: "store_day_session", entityId: session.id,
      metadata: { expectedCashMinor, closingCashCountedMinor: input.closingCashCountedMinor, varianceMinor }
    });
    return { session: closed, expectedCashMinor, replayed: false };
  }, { behavior: "immediate" })));
}

export async function getCurrentStoreDay(db: any, context: RetailBusinessContext) {
  assertPermission(context, "stores.manage");
  const session = await findOpenStoreDay(db, context);
  if (!session) return null;
  const events = await db.select().from(cashDrawerEvents).where(and(
    eq(cashDrawerEvents.businessId, context.businessId),
    eq(cashDrawerEvents.storeId, context.storeId!),
    eq(cashDrawerEvents.sessionId, session.id)
  ));
  const expectedCashMinor = events.reduce((sum: number, event: { amountDeltaMinor: number }) => sum + event.amountDeltaMinor, 0);
  return { session, events, expectedCashMinor };
}

export async function getStoreOperatingSchedule(db: any, context: RetailBusinessContext) {
  assertPermission(context, "stores.manage");
  const storeId = context.storeId;
  if (!storeId) throw new StoreDayValidationError("A store-scoped business context is required.");
  return db.select().from(storeOperatingSchedules).where(and(
    eq(storeOperatingSchedules.businessId, context.businessId),
    eq(storeOperatingSchedules.storeId, storeId)
  )).orderBy(asc(storeOperatingSchedules.dayOfWeek));
}

export async function setStoreOperatingSchedule(db: any, context: RetailBusinessContext, days: Array<{
  dayOfWeek: number; isClosed: boolean; opensAt?: string | null; closesAt?: string | null;
}>) {
  assertPermission(context, "stores.manage");
  const storeId = context.storeId;
  if (!storeId) throw new StoreDayValidationError("A store-scoped business context is required.");
  if (!Array.isArray(days) || days.length !== 7) {
    throw new StoreDayValidationError("A weekly schedule must define all seven days.");
  }
  const seen = new Set<number>();
  const normalized = days.map((day) => {
    if (!Number.isInteger(day.dayOfWeek) || day.dayOfWeek < 0 || day.dayOfWeek > 6 || seen.has(day.dayOfWeek)) {
      throw new StoreDayValidationError("Each weekday from 0 (Sunday) to 6 (Saturday) must appear exactly once.");
    }
    seen.add(day.dayOfWeek);
    if (typeof day.isClosed !== "boolean") throw new StoreDayValidationError("Each schedule day must specify isClosed.");
    if (day.isClosed) return { dayOfWeek: day.dayOfWeek, isClosed: true, opensAt: null, closesAt: null };
    const opensAt = day.opensAt ?? "";
    const closesAt = day.closesAt ?? "";
    const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    if (!timePattern.test(opensAt) || !timePattern.test(closesAt) || opensAt >= closesAt) {
      throw new StoreDayValidationError("Open and close times must be valid local HH:MM values, with closing later than opening.");
    }
    return { dayOfWeek: day.dayOfWeek, isClosed: false, opensAt, closesAt };
  });

  await db.transaction(async (tx: any) => {
    const now = new Date();
    for (const day of normalized) {
      await tx.insert(storeOperatingSchedules).values({
        id: randomUUID(), businessId: context.businessId, storeId,
        dayOfWeek: day.dayOfWeek, isClosed: day.isClosed,
        opensAt: day.opensAt, closesAt: day.closesAt,
        updatedByUserId: context.userId, createdAt: now, updatedAt: now
      }).onConflictDoUpdate({
        target: [
          storeOperatingSchedules.businessId,
          storeOperatingSchedules.storeId,
          storeOperatingSchedules.dayOfWeek
        ],
        set: {
          isClosed: day.isClosed, opensAt: day.opensAt, closesAt: day.closesAt,
          updatedByUserId: context.userId, updatedAt: now
        }
      });
    }
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "store_schedule.updated", entityType: "store", entityId: storeId,
      metadata: { dayCount: normalized.length }
    });
  });
  return getStoreOperatingSchedule(db, context);
}

export async function recordCashAdjustment(db: any, context: RetailBusinessContext, input: {
  eventType: "cash_in" | "cash_out" | "cash_drop" | "cash_payout";
  amountMinor: number; idempotencyKey: string; note?: string | null;
}) {
  assertPermission(context, "stores.manage");
  const storeId = context.storeId;
  if (!storeId) throw new StoreDayValidationError("A store-scoped business context is required.");
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new StoreDayValidationError("Cash adjustment amount must be a positive integer in paise.");
  }
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey || idempotencyKey.length > 160) {
    throw new StoreDayValidationError("An idempotency key of 1 to 160 characters is required.");
  }
  const note = input.note?.trim() || null;
  if (note && note.length > 500) throw new StoreDayValidationError("Cash adjustment note is too long.");
  const amountDeltaMinor = input.eventType === "cash_in" ? input.amountMinor : -input.amountMinor;

  return withStoreWriteLock(storeId, () => withSqliteWriteRetry<any>(() => db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(cashDrawerEvents).where(and(
      eq(cashDrawerEvents.businessId, context.businessId),
      eq(cashDrawerEvents.idempotencyKey, idempotencyKey)
    )).limit(1);
    if (existing) {
      if (existing.storeId !== storeId || existing.eventType !== input.eventType ||
          existing.amountDeltaMinor !== amountDeltaMinor || existing.note !== note) {
        throw new StoreDayConflictError("The cash adjustment idempotency key was already used for a different request.");
      }
      return { event: existing, expectedCashMinor: await cashBalance(tx, context, existing.sessionId), replayed: true };
    }
    const session = await findOpenStoreDay(tx, context);
    if (!session) throw new StoreDayNotOpenError();
    const event = await recordCashDrawerEventInTransaction(tx, context, session.id, {
      eventType: input.eventType, amountDeltaMinor, idempotencyKey,
      referenceType: "cash_adjustment", note
    });
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "cash_drawer.adjusted", entityType: "cash_drawer_event", entityId: event.id,
      metadata: { eventType: input.eventType, amountDeltaMinor, note }
    });
    return { event, expectedCashMinor: await cashBalance(tx, context, session.id), replayed: false };
  }, { behavior: "immediate" })));
}
