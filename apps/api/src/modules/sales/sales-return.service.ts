import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  auditEvents, inventoryBalances, inventoryMovements, saleItems,
  salePayments, saleRefunds, saleReturnItems, saleReturns, sales, storeCounters
} from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import { withSqliteWriteRetry, withStoreWriteLock } from "../../db/sqlite-retry.js";
import type { RetailBusinessContext } from "../inventory/inventory.service.js";
import { findOpenStoreDay, recordCashDrawerEventInTransaction, StoreDayNotOpenError } from "../operations/store-day.service.js";
import { postJournalEntryInTransaction } from "../finance/accounting.service.js";

const REFUND_METHODS = new Set(["cash", "upi", "card", "bank_transfer", "other"]);

export class SaleReturnValidationError extends Error {
  constructor(message: string) { super(message); this.name = "SaleReturnValidationError"; }
}
export class SaleReturnConflictError extends Error {
  constructor(message: string) { super(message); this.name = "SaleReturnConflictError"; }
}

function roundHalfUp(numerator: bigint, denominator: bigint) {
  return (numerator + denominator / 2n) / denominator;
}

export async function createSaleReturn(db: any, context: RetailBusinessContext, saleId: string, input: {
  idempotencyKey: string; reason?: string | null;
  items: Array<{ saleItemId: string; quantityMicros: number; restock: boolean }>;
  refunds: Array<{ method: string; amountMinor: number; reference?: string | null }>;
  returnType?: "return" | "void";
}) {
  const returnType = input.returnType ?? "return";
  assertPermission(context, returnType === "void" ? "pos.void" : "pos.refund");
  const storeId = context.storeId;
  if (!storeId) throw new SaleReturnValidationError("A store-scoped business context is required.");
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey || idempotencyKey.length > 160) {
    throw new SaleReturnValidationError("An idempotency key of 1 to 160 characters is required.");
  }
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 100) {
    throw new SaleReturnValidationError("A return must contain between 1 and 100 item lines.");
  }
  if (!Array.isArray(input.refunds) || input.refunds.length > 5) {
    throw new SaleReturnValidationError("A return can contain up to 5 refund allocations.");
  }
  const seen = new Set<string>();
  const items = input.items.map((item) => {
    if (!item.saleItemId || seen.has(item.saleItemId)) {
      throw new SaleReturnValidationError("Each original sale line may appear only once in a return.");
    }
    seen.add(item.saleItemId);
    if (!Number.isSafeInteger(item.quantityMicros) || item.quantityMicros <= 0) {
      throw new SaleReturnValidationError("Return quantity must be a positive integer in millionths of the base unit.");
    }
    if (typeof item.restock !== "boolean") throw new SaleReturnValidationError("Each return line must explicitly state whether stock is being restocked.");
    return { saleItemId: item.saleItemId, quantityMicros: item.quantityMicros, restock: item.restock };
  });
  const refunds = input.refunds.map((refund) => {
    if (!REFUND_METHODS.has(refund.method)) throw new SaleReturnValidationError("Unsupported refund method.");
    if (!Number.isSafeInteger(refund.amountMinor) || refund.amountMinor <= 0) {
      throw new SaleReturnValidationError("Refund allocations must be positive integer paise.");
    }
    return { method: refund.method, amountMinor: refund.amountMinor, reference: refund.reference?.trim() || null };
  });
  const reason = input.reason?.trim() || null;
  if (reason && reason.length > 500) throw new SaleReturnValidationError("Return reason is too long.");
  const fingerprint = createHash("sha256").update(JSON.stringify({
    businessId: context.businessId, storeId, saleId, returnType, items, refunds, reason
  })).digest("hex");

  return withStoreWriteLock(storeId, () => withSqliteWriteRetry<any>(() => db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(saleReturns).where(and(
      eq(saleReturns.businessId, context.businessId),
      eq(saleReturns.idempotencyKey, idempotencyKey)
    )).limit(1);
    if (existing) {
      if (existing.storeId !== storeId || existing.saleId !== saleId || existing.returnType !== returnType || existing.requestFingerprint !== fingerprint) {
        throw new SaleReturnConflictError("The idempotency key was already used for a different return.");
      }
      const existingItems = await tx.select().from(saleReturnItems).where(and(
        eq(saleReturnItems.businessId, context.businessId),
        eq(saleReturnItems.storeId, storeId),
        eq(saleReturnItems.returnId, existing.id)
      ));
      const existingRefunds = await tx.select().from(saleRefunds).where(and(
        eq(saleRefunds.businessId, context.businessId),
        eq(saleRefunds.storeId, storeId),
        eq(saleRefunds.returnId, existing.id)
      ));
      return { return: existing, items: existingItems, refunds: existingRefunds, replayed: true };
    }

    const [sale] = await tx.select().from(sales).where(and(
      eq(sales.id, saleId), eq(sales.businessId, context.businessId), eq(sales.storeId, storeId)
    )).limit(1);
    if (!sale) throw new SaleReturnValidationError("The original sale does not exist in this store.");
    if (returnType === "void") {
      const priorReturns = await tx.select({ id: saleReturns.id }).from(saleReturns).where(and(
        eq(saleReturns.businessId, context.businessId), eq(saleReturns.storeId, storeId), eq(saleReturns.saleId, saleId)
      ));
      if (priorReturns.length > 0) throw new SaleReturnConflictError("A sale with existing returns cannot be voided.");
      const originalItems = await tx.select().from(saleItems).where(and(
        eq(saleItems.businessId, context.businessId), eq(saleItems.storeId, storeId), eq(saleItems.saleId, saleId)
      ));
      const originalPayments = await tx.select().from(salePayments).where(and(
        eq(salePayments.businessId, context.businessId), eq(salePayments.storeId, storeId), eq(salePayments.saleId, saleId)
      ));
      const originalTender = new Map<string, number>();
      const refundTender = new Map<string, number>();
      for (const payment of originalPayments) originalTender.set(payment.method, (originalTender.get(payment.method) ?? 0) + payment.amountMinor);
      for (const refund of refunds) refundTender.set(refund.method, (refundTender.get(refund.method) ?? 0) + refund.amountMinor);
      if (originalTender.size !== refundTender.size || [...originalTender].some(([method, amount]) => refundTender.get(method) !== amount)) {
        throw new SaleReturnValidationError("A sale void must reverse the original payment-method allocations.");
      }
      if (items.length !== originalItems.length || items.some((item) => {
        const original = originalItems.find((line: { id: string }) => line.id === item.saleItemId);
        return !original || item.quantityMicros !== original.quantityMicros || !item.restock;
      })) throw new SaleReturnValidationError("A sale void must reverse every original sale line and restock all quantities.");
    }

    const returnLines = [];
    let refundTotal = 0n;
    let restockedCogsMinor = 0n;
    for (const requested of items) {
      const [original] = await tx.select().from(saleItems).where(and(
        eq(saleItems.id, requested.saleItemId),
        eq(saleItems.businessId, context.businessId),
        eq(saleItems.storeId, storeId),
        eq(saleItems.saleId, saleId)
      )).limit(1);
      if (!original) throw new SaleReturnValidationError("A return line does not belong to the original sale.");
      const previous = await tx.select().from(saleReturnItems).where(and(
        eq(saleReturnItems.businessId, context.businessId),
        eq(saleReturnItems.storeId, storeId),
        eq(saleReturnItems.saleItemId, original.id)
      ));
      const returnedQuantity = previous.reduce((sum: number, row: { quantityMicros: number }) => sum + row.quantityMicros, 0);
      const returnedRefund = previous.reduce((sum: number, row: { refundMinor: number }) => sum + row.refundMinor, 0);
      const returnedTax = previous.reduce((sum: number, row: { taxMinor?: number }) => sum + (row.taxMinor ?? 0), 0);
      const remainingQuantity = original.quantityMicros - returnedQuantity;
      const remainingRefund = original.lineTotalMinor - returnedRefund;
      const remainingTax = original.taxMinor - returnedTax;
      const previouslyRestockedQuantity = previous
        .filter((row: { restock: boolean }) => row.restock)
        .reduce((sum: number, row: { quantityMicros: number }) => sum + row.quantityMicros, 0);
      const originalCogsMinor = roundHalfUp(BigInt(original.unitCostMinor) * BigInt(original.quantityMicros), 1_000_000n);
      const previouslyRestockedCogs = roundHalfUp(originalCogsMinor * BigInt(previouslyRestockedQuantity), BigInt(original.quantityMicros));
      const nextRestockedQuantity = previouslyRestockedQuantity + (requested.restock ? requested.quantityMicros : 0);
      const nextRestockedCogs = roundHalfUp(originalCogsMinor * BigInt(nextRestockedQuantity), BigInt(original.quantityMicros));
      restockedCogsMinor += nextRestockedCogs - previouslyRestockedCogs;
      if (requested.quantityMicros > remainingQuantity) {
        throw new SaleReturnConflictError("The requested quantity exceeds the quantity still eligible for return.");
      }
      let lineRefund = requested.quantityMicros === remainingQuantity
        ? BigInt(remainingRefund)
        : roundHalfUp(BigInt(original.lineTotalMinor) * BigInt(requested.quantityMicros), BigInt(original.quantityMicros));
      if (lineRefund > BigInt(remainingRefund)) lineRefund = BigInt(remainingRefund);
      const refundMinor = Number(lineRefund);
      let lineTax = requested.quantityMicros === remainingQuantity
        ? BigInt(remainingTax)
        : roundHalfUp(BigInt(remainingTax) * BigInt(requested.quantityMicros), BigInt(remainingQuantity));
      if (lineTax > BigInt(remainingTax)) lineTax = BigInt(remainingTax);
      const taxMinor = Number(lineTax);
      refundTotal += lineRefund;
      returnLines.push({
        id: randomUUID(), businessId: context.businessId, storeId,
        saleItemId: original.id, productId: original.productId,
        quantityMicros: requested.quantityMicros, refundMinor, taxMinor, restock: requested.restock,
        unitCostMinor: original.unitCostMinor
      });
    }
    if (refundTotal > BigInt(Number.MAX_SAFE_INTEGER)) throw new SaleReturnValidationError("Refund total exceeds the supported monetary range.");
    if (restockedCogsMinor > BigInt(Number.MAX_SAFE_INTEGER)) throw new SaleReturnValidationError("Restocked inventory cost exceeds the supported monetary range.");
    const refundTotalMinor = Number(refundTotal);
    const restockedCogs = Number(restockedCogsMinor);
    if (returnType === "void" && refundTotalMinor !== sale.totalMinor) throw new SaleReturnValidationError("A sale void must refund the full original sale total.");
    const allocatedRefund = refunds.reduce((sum, refund) => sum + BigInt(refund.amountMinor), 0n);
    if (allocatedRefund !== refundTotal) {
      throw new SaleReturnValidationError("Refund allocations must exactly equal the calculated return value.");
    }
    if (refundTotal === 0n && refunds.length > 0) {
      throw new SaleReturnValidationError("A zero-value return cannot contain refund allocations.");
    }

    const cashRefundMinor = refunds.filter((refund) => refund.method === "cash")
      .reduce((sum, refund) => sum + refund.amountMinor, 0);
    const storeDay = cashRefundMinor > 0 ? await findOpenStoreDay(tx, context) : null;
    if (cashRefundMinor > 0 && !storeDay) throw new StoreDayNotOpenError();

    const now = new Date();
    const [counter] = await tx.insert(storeCounters).values({
      businessId: context.businessId, storeId, counterKey: returnType === "void" ? "sale_void" : "sale_return",
      currentValue: 1, updatedAt: now
    }).onConflictDoUpdate({
      target: [storeCounters.storeId, storeCounters.counterKey],
      set: { currentValue: sql`${storeCounters.currentValue} + 1`, updatedAt: now }
    }).returning();
    const returnId = randomUUID();
    const returnNumber = `${returnType === "void" ? "V" : "R"}-${String(counter.currentValue).padStart(8, "0")}`;
    const [returnRecord] = await tx.insert(saleReturns).values({
      id: returnId, businessId: context.businessId, storeId, saleId, returnType,
      returnNumber, processedByUserId: context.userId, reason, refundTotalMinor,
      idempotencyKey, requestFingerprint: fingerprint
    }).returning();

    const persistedItems = returnLines.map(({ unitCostMinor, ...item }) => ({ ...item, returnId }));
    await tx.insert(saleReturnItems).values(persistedItems);
    if (refunds.length > 0) {
      await tx.insert(saleRefunds).values(refunds.map((refund) => ({
        id: randomUUID(), businessId: context.businessId, storeId, returnId,
        method: refund.method as any, amountMinor: refund.amountMinor, reference: refund.reference
      })));
    }
    if (cashRefundMinor > 0 && storeDay) {
      await recordCashDrawerEventInTransaction(tx, context, storeDay.id, {
        eventType: "cash_refund", amountDeltaMinor: -cashRefundMinor,
        idempotencyKey: `sale_return:${returnId}:cash`,
        referenceType: returnType === "void" ? "sale_void" : "sale_return", referenceId: returnId, occurredAt: now
      });
    }

    for (const item of returnLines) {
      if (!item.restock) continue;
      const [balance] = await tx.select().from(inventoryBalances).where(and(
        eq(inventoryBalances.businessId, context.businessId),
        eq(inventoryBalances.storeId, storeId),
        eq(inventoryBalances.productId, item.productId)
      )).limit(1);
      if (!balance) {
        await tx.insert(inventoryBalances).values({
          businessId: context.businessId, storeId, productId: item.productId,
          quantityMicros: item.quantityMicros, updatedAt: now
        });
      } else {
        await tx.update(inventoryBalances).set({
          quantityMicros: sql`${inventoryBalances.quantityMicros} + ${item.quantityMicros}`,
          updatedAt: now
        }).where(and(
          eq(inventoryBalances.businessId, context.businessId),
          eq(inventoryBalances.storeId, storeId),
          eq(inventoryBalances.productId, item.productId)
        ));
      }
      await tx.insert(inventoryMovements).values({
        id: randomUUID(), businessId: context.businessId, storeId,
        productId: item.productId, movementType: "customer_return",
        quantityDeltaMicros: item.quantityMicros, unitCostMinor: item.unitCostMinor,
        referenceType: returnType === "void" ? "sale_void" : "sale_return", referenceId: returnId,
        idempotencyKey: `${returnType === "void" ? "sale_void" : "sale_return"}:${returnId}:${item.saleItemId}`,
        actorUserId: context.userId, occurredAt: now
      });
    }

    if (refundTotalMinor > 0 || restockedCogs > 0) {
      const taxRefundMinor = returnLines.reduce((sum: number, item: { taxMinor: number }) => sum + item.taxMinor, 0);
      const returnJournalLines: Array<{accountCode:string;debitMinor?:number;creditMinor?:number}> = [];
      if (refundTotalMinor - taxRefundMinor > 0) returnJournalLines.push({ accountCode: "4050", debitMinor: refundTotalMinor - taxRefundMinor });
      if (taxRefundMinor > 0) returnJournalLines.push({ accountCode: "2100", debitMinor: taxRefundMinor });
      for (const refund of refunds) returnJournalLines.push({
        accountCode: refund.method === "cash" ? "1000" : "1010", creditMinor: refund.amountMinor
      });
      if (restockedCogs > 0) {
        returnJournalLines.push({ accountCode: "1200", debitMinor: restockedCogs });
        returnJournalLines.push({ accountCode: "5000", creditMinor: restockedCogs });
      }
      await postJournalEntryInTransaction(tx, context, {
        idempotencyKey: `sale-return:${returnId}`, description: `${returnType === "void" ? "Sale void" : "Sale return"} ${returnNumber}`,
        sourceType: returnType === "void" ? "sale_void" : "sale_return", sourceId: returnId, lines: returnJournalLines
      });
    }
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: returnType === "void" ? "sale.voided" : "sale.returned", entityType: returnType === "void" ? "sale_void" : "sale_return", entityId: returnId,
      metadata: { saleId, returnNumber, refundTotalMinor, itemCount: persistedItems.length }
    });
    return { return: returnRecord, items: persistedItems, refunds, replayed: false };
  }, { behavior: "immediate" })));
}

export async function createSaleVoid(db: any, context: RetailBusinessContext, saleId: string, input: {
  idempotencyKey: string; reason?: string | null;
  refunds: Array<{ method: string; amountMinor: number; reference?: string | null }>;
}) {
  assertPermission(context, "pos.void");
  const storeId = context.storeId;
  if (!storeId) throw new SaleReturnValidationError("A store-scoped business context is required.");
  const [sale] = await db.select({ id: sales.id }).from(sales).where(and(
    eq(sales.id, saleId), eq(sales.businessId, context.businessId), eq(sales.storeId, storeId)
  )).limit(1);
  if (!sale) throw new SaleReturnValidationError("The original sale does not exist in this store.");
  const originalItems = await db.select().from(saleItems).where(and(
    eq(saleItems.businessId, context.businessId), eq(saleItems.storeId, storeId), eq(saleItems.saleId, saleId)
  ));
  if (originalItems.length === 0) throw new SaleReturnValidationError("The original sale has no item lines.");
  return createSaleReturn(db, context, saleId, {
    ...input, returnType: "void",
    items: originalItems.map((item: { id: string; quantityMicros: number }) => ({
      saleItemId: item.id, quantityMicros: item.quantityMicros, restock: true
    }))
  });
}

export async function listSaleReturns(db: any, context: RetailBusinessContext, saleId: string) {
  assertPermission(context, "sales.read");
  const storeId = context.storeId;
  if (!storeId) throw new SaleReturnValidationError("A store-scoped business context is required.");
  const returns = await db.select().from(saleReturns).where(and(
    eq(saleReturns.businessId, context.businessId),
    eq(saleReturns.storeId, storeId),
    eq(saleReturns.saleId, saleId)
  )).orderBy(desc(saleReturns.createdAt));
  return Promise.all(returns.map(async (returnRecord: { id: string }) => {
    const [items, refunds] = await Promise.all([
      db.select().from(saleReturnItems).where(and(
        eq(saleReturnItems.businessId, context.businessId),
        eq(saleReturnItems.storeId, storeId),
        eq(saleReturnItems.returnId, returnRecord.id)
      )),
      db.select().from(saleRefunds).where(and(
        eq(saleRefunds.businessId, context.businessId),
        eq(saleRefunds.storeId, storeId),
        eq(saleRefunds.returnId, returnRecord.id)
      ))
    ]);
    return { ...returnRecord, items, refunds };
  }));
}
