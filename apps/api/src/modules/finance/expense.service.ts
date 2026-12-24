import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { auditEvents, expenses, storeCounters } from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import { withSqliteWriteRetry, withStoreWriteLock } from "../../db/sqlite-retry.js";
import type { RetailBusinessContext } from "../inventory/inventory.service.js";
import { postJournalEntryInTransaction } from "./accounting.service.js";
import {
  findOpenStoreDay, recordCashDrawerEventInTransaction, StoreDayNotOpenError
} from "../operations/store-day.service.js";

const PAYMENT_METHODS = new Set(["cash", "upi", "card", "bank_transfer", "other"]);

export class ExpenseValidationError extends Error {
  constructor(message: string) { super(message); this.name = "ExpenseValidationError"; }
}
export class ExpenseConflictError extends Error {
  constructor(message: string) { super(message); this.name = "ExpenseConflictError"; }
}

export async function createExpense(db: any, context: RetailBusinessContext, input: {
  category: string; description: string; amountMinor: number;
  paymentMethod: string; idempotencyKey: string; reference?: string | null;
}) {
  assertPermission(context, "finance.manage");
  const storeId = context.storeId;
  if (!storeId) throw new ExpenseValidationError("A store-scoped business context is required.");
  const category = input.category.trim();
  const description = input.description.trim();
  const reference = input.reference?.trim() || null;
  const idempotencyKey = input.idempotencyKey.trim();
  if (!category || category.length > 80) throw new ExpenseValidationError("Expense category is required and must be at most 80 characters.");
  if (!description || description.length > 500) throw new ExpenseValidationError("Expense description is required and must be at most 500 characters.");
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new ExpenseValidationError("Expense amount must be a positive integer in paise.");
  if (!PAYMENT_METHODS.has(input.paymentMethod)) throw new ExpenseValidationError("Unsupported expense payment method.");
  if (!idempotencyKey || idempotencyKey.length > 160) throw new ExpenseValidationError("An idempotency key of 1 to 160 characters is required.");
  if (reference && reference.length > 160) throw new ExpenseValidationError("Expense reference is too long.");
  const fingerprint = createHash("sha256").update(JSON.stringify({
    businessId: context.businessId, storeId, category, description,
    amountMinor: input.amountMinor, paymentMethod: input.paymentMethod, reference
  })).digest("hex");

  return withStoreWriteLock(storeId, () => withSqliteWriteRetry<any>(() => db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(expenses).where(and(
      eq(expenses.businessId, context.businessId),
      eq(expenses.idempotencyKey, idempotencyKey)
    )).limit(1);
    if (existing) {
      if (existing.storeId !== storeId || existing.requestFingerprint !== fingerprint) {
        throw new ExpenseConflictError("The expense idempotency key was already used for a different request.");
      }
      return { expense: existing, replayed: true };
    }

    const storeDay = input.paymentMethod === "cash" ? await findOpenStoreDay(tx, context) : null;
    if (input.paymentMethod === "cash" && !storeDay) throw new StoreDayNotOpenError();
    const now = new Date();
    const [counter] = await tx.insert(storeCounters).values({
      businessId: context.businessId, storeId, counterKey: "expense",
      currentValue: 1, updatedAt: now
    }).onConflictDoUpdate({
      target: [storeCounters.storeId, storeCounters.counterKey],
      set: { currentValue: sql`${storeCounters.currentValue} + 1`, updatedAt: now }
    }).returning();
    const expenseId = randomUUID();
    const expenseNumber = `EXP-${String(counter.currentValue).padStart(8, "0")}`;
    const [expense] = await tx.insert(expenses).values({
      id: expenseId, businessId: context.businessId, storeId, expenseNumber,
      category, description, amountMinor: input.amountMinor,
      paymentMethod: input.paymentMethod as any, reference,
      recordedByUserId: context.userId, idempotencyKey, requestFingerprint: fingerprint,
      incurredAt: now
    }).returning();

    if (input.paymentMethod === "cash" && storeDay) {
      await recordCashDrawerEventInTransaction(tx, context, storeDay.id, {
        eventType: "cash_payout", amountDeltaMinor: -input.amountMinor,
        idempotencyKey: `expense:${expenseId}:cash`,
        referenceType: "expense", referenceId: expenseId, note: description, occurredAt: now
      });
    }
    await postJournalEntryInTransaction(tx, context, {
      idempotencyKey: `expense:${expenseId}`, description: `Expense ${expenseNumber}: ${description}`,
      sourceType: "expense", sourceId: expenseId,
      lines: [
        { accountCode: "6000", debitMinor: input.amountMinor },
        { accountCode: input.paymentMethod === "cash" ? "1000" : "1010", creditMinor: input.amountMinor }
      ]
    });
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "expense.recorded", entityType: "expense", entityId: expenseId,
      metadata: { expenseNumber, category, amountMinor: input.amountMinor, paymentMethod: input.paymentMethod }
    });
    return { expense, replayed: false };
  }, { behavior: "immediate" })));
}

export async function listExpenses(db: any, context: RetailBusinessContext, limit = 100) {
  assertPermission(context, "finance.manage");
  const storeId = context.storeId;
  if (!storeId) throw new ExpenseValidationError("A store-scoped business context is required.");
  const safeLimit = Number.isInteger(limit) ? Math.max(1, Math.min(limit, 250)) : 100;
  return db.select().from(expenses).where(and(
    eq(expenses.businessId, context.businessId), eq(expenses.storeId, storeId)
  )).orderBy(desc(expenses.incurredAt)).limit(safeLimit);
}
