import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import {
  auditEvents, customers, inventoryBalances, inventoryMovements, products,
  saleItems, salePayments, sales, storeCounters
} from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import { withSqliteWriteRetry, withStoreWriteLock } from "../../db/sqlite-retry.js";
import { InsufficientStockError, type RetailBusinessContext } from "../inventory/inventory.service.js";
import { findOpenStoreDay, recordCashDrawerEventInTransaction, StoreDayNotOpenError } from "../operations/store-day.service.js";
import { postJournalEntryInTransaction } from "../finance/accounting.service.js";

const PAYMENT_METHODS = new Set(["cash", "upi", "card", "bank_transfer", "other"]);
const QUANTITY_SCALE = 1_000_000n;

export class SaleValidationError extends Error {
  constructor(message: string) { super(message); this.name = "SaleValidationError"; }
}
export class SaleConflictError extends Error {
  constructor(message: string) { super(message); this.name = "SaleConflictError"; }
}

function safeInteger(value: bigint, field: string) {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new SaleValidationError(`${field} exceeds the supported monetary range.`);
  }
  return Number(value);
}

function roundHalfUp(numerator: bigint, denominator: bigint) {
  return (numerator + denominator / 2n) / denominator;
}

export async function createSale(db: any, context: RetailBusinessContext, input: {
  idempotencyKey: string;
  customerId?: string | null;
  items: Array<{ productId: string; quantityMicros: number; discountMinor?: number }>;
  payments: Array<{ method: string; amountMinor: number; cashReceivedMinor?: number; reference?: string | null }>;
}) {
  assertPermission(context, "pos.sell");
  const storeId = context.storeId;
  if (!storeId) throw new SaleValidationError("A store-scoped business context is required.");
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey || idempotencyKey.length > 160) {
    throw new SaleValidationError("An idempotency key of 1 to 160 characters is required.");
  }
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 100) {
    throw new SaleValidationError("A sale must contain between 1 and 100 item lines.");
  }
  if (!Array.isArray(input.payments) || input.payments.length < 1 || input.payments.length > 5) {
    throw new SaleValidationError("A sale must contain between 1 and 5 payment allocations.");
  }
  const seenProducts = new Set<string>();
  const normalizedItems = input.items.map((item) => {
    if (!item.productId || seenProducts.has(item.productId)) {
      throw new SaleValidationError("Each product may appear only once in a sale.");
    }
    seenProducts.add(item.productId);
    if (!Number.isSafeInteger(item.quantityMicros) || item.quantityMicros <= 0) {
      throw new SaleValidationError("Sale quantity must be a positive integer in millionths of the base unit.");
    }
    const discountMinor = item.discountMinor ?? 0;
    if (!Number.isSafeInteger(discountMinor) || discountMinor < 0) {
      throw new SaleValidationError("Line discount must be a non-negative integer in paise.");
    }
    return { productId: item.productId, quantityMicros: item.quantityMicros, discountMinor };
  });
  const normalizedPayments = input.payments.map((payment) => {
    if (!PAYMENT_METHODS.has(payment.method)) throw new SaleValidationError("Unsupported payment method.");
    if (!Number.isSafeInteger(payment.amountMinor) || payment.amountMinor <= 0) {
      throw new SaleValidationError("Payment amounts must be positive integer paise.");
    }
    const cashReceivedMinor = payment.cashReceivedMinor ?? payment.amountMinor;
    if (payment.method === "cash") {
      if (!Number.isSafeInteger(cashReceivedMinor) || cashReceivedMinor < payment.amountMinor) throw new SaleValidationError("Cash received must be at least the cash amount allocated to this sale.");
    } else if (payment.cashReceivedMinor !== undefined) {
      throw new SaleValidationError("Cash received can only be supplied for a cash payment.");
    }
    if (payment.reference !== undefined && payment.reference !== null && typeof payment.reference !== "string") {
      throw new SaleValidationError("Payment reference must be text.");
    }
    const reference = payment.reference?.trim() || null;
    if (reference && reference.length > 160) throw new SaleValidationError("Payment reference must be at most 160 characters.");
    return { method: payment.method, amountMinor: payment.amountMinor, cashReceivedMinor: payment.method === "cash" ? cashReceivedMinor : null, reference };
  });
  const customerId = input.customerId?.trim() || null;
  const fingerprint = createHash("sha256").update(JSON.stringify({
    businessId: context.businessId, storeId, customerId, items: normalizedItems, payments: normalizedPayments
  })).digest("hex");

  return withStoreWriteLock(storeId, () => withSqliteWriteRetry<any>(() => db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(sales).where(and(
      eq(sales.businessId, context.businessId),
      eq(sales.idempotencyKey, idempotencyKey)
    )).limit(1);
    if (existing) {
      if (existing.storeId !== storeId || existing.requestFingerprint !== fingerprint) {
        throw new SaleConflictError("The idempotency key was already used for a different sale request.");
      }
      const existingItems = await tx.select().from(saleItems).where(and(
        eq(saleItems.businessId, context.businessId), eq(saleItems.saleId, existing.id)
      ));
      const existingPayments = await tx.select().from(salePayments).where(and(
        eq(salePayments.businessId, context.businessId), eq(salePayments.saleId, existing.id)
      ));
      return { sale: existing, items: existingItems, payments: existingPayments, replayed: true };
    }

    if (customerId) {
      const [customer] = await tx.select({ id: customers.id }).from(customers).where(and(
        eq(customers.id, customerId),
        eq(customers.businessId, context.businessId),
        eq(customers.isActive, true)
      )).limit(1);
      if (!customer) throw new SaleValidationError("The selected customer is not active in this business.");
    }

    const storeDay = await findOpenStoreDay(tx, context);
    if (!storeDay) throw new StoreDayNotOpenError();

    const pricedItems = [];
    let subtotalMinor = 0n;
    let discountMinor = 0n;
    let taxMinor = 0n;
    let totalMinor = 0n;
    let costOfGoodsSoldMinor = 0n;
    for (const item of normalizedItems) {
      const [product] = await tx.select().from(products).where(and(
        eq(products.id, item.productId),
        eq(products.businessId, context.businessId),
        eq(products.isActive, true)
      )).limit(1);
      if (!product) throw new SaleValidationError("A sale item is not an active product in this business.");
      const gross = roundHalfUp(BigInt(product.sellingPriceMinor) * BigInt(item.quantityMicros), QUANTITY_SCALE);
      const grossMinor = safeInteger(gross, "Line amount");
      if (item.discountMinor > grossMinor) throw new SaleValidationError("A line discount cannot exceed its gross amount.");
      const taxable = gross - BigInt(item.discountMinor);
      const lineTax = roundHalfUp(taxable * BigInt(product.taxRateBps), 10_000n);
      const lineTotal = taxable + lineTax;
      const lineCost = roundHalfUp(BigInt(product.costPriceMinor) * BigInt(item.quantityMicros), QUANTITY_SCALE);
      safeInteger(lineCost, "Cost of goods sold");
      costOfGoodsSoldMinor += lineCost;
      subtotalMinor += gross;
      discountMinor += BigInt(item.discountMinor);
      taxMinor += lineTax;
      totalMinor += lineTotal;
      pricedItems.push({
        id: randomUUID(), businessId: context.businessId, storeId, productId: product.id,
        productSkuSnapshot: product.sku, productNameSnapshot: product.name,
        quantityMicros: item.quantityMicros, unitPriceMinor: product.sellingPriceMinor,
        discountMinor: item.discountMinor, taxRateBps: product.taxRateBps,
        taxMinor: safeInteger(lineTax, "Line tax"),
        lineTotalMinor: safeInteger(lineTotal, "Line total"),
        unitCostMinor: product.costPriceMinor
      });
    }
    const subtotal = safeInteger(subtotalMinor, "Subtotal");
    const discount = safeInteger(discountMinor, "Discount");
    const tax = safeInteger(taxMinor, "Tax");
    const total = safeInteger(totalMinor, "Total");
    const costOfGoodsSold = safeInteger(costOfGoodsSoldMinor, "Cost of goods sold");
    const paymentTotal = normalizedPayments.reduce((sum, payment) => sum + BigInt(payment.amountMinor), 0n);
    if (paymentTotal !== totalMinor) throw new SaleValidationError("Payment allocations must exactly equal the sale total.");

    const now = new Date();
    const [counter] = await tx.insert(storeCounters).values({
      businessId: context.businessId, storeId, counterKey: "sales_receipt", currentValue: 1, updatedAt: now
    }).onConflictDoUpdate({
      target: [storeCounters.storeId, storeCounters.counterKey],
      set: { currentValue: sql`${storeCounters.currentValue} + 1`, updatedAt: now }
    }).returning();
    const saleId = randomUUID();
    const receiptNumber = `S-${String(counter.currentValue).padStart(8, "0")}`;
    const [sale] = await tx.insert(sales).values({
      id: saleId, businessId: context.businessId, storeId, receiptNumber,
      customerId, cashierUserId: context.userId, subtotalMinor: subtotal, discountMinor: discount,
      taxMinor: tax, totalMinor: total, idempotencyKey, requestFingerprint: fingerprint
    }).returning();

    for (const item of pricedItems) {
      const [balance] = await tx.update(inventoryBalances).set({
        quantityMicros: sql`${inventoryBalances.quantityMicros} - ${item.quantityMicros}`,
        updatedAt: now
      }).where(and(
        eq(inventoryBalances.businessId, context.businessId),
        eq(inventoryBalances.storeId, storeId),
        eq(inventoryBalances.productId, item.productId),
        gte(inventoryBalances.quantityMicros, item.quantityMicros)
      )).returning();
      if (!balance) throw new InsufficientStockError();
      await tx.insert(inventoryMovements).values({
        id: randomUUID(), businessId: context.businessId, storeId,
        productId: item.productId, movementType: "sale",
        quantityDeltaMicros: -item.quantityMicros, unitCostMinor: item.unitCostMinor,
        referenceType: "sale", referenceId: saleId,
        idempotencyKey: `sale:${saleId}:${item.productId}`,
        actorUserId: context.userId, occurredAt: now
      });
    }

    await tx.insert(saleItems).values(pricedItems.map((item) => ({ ...item, saleId })));
    await tx.insert(salePayments).values(normalizedPayments.map((payment) => ({
      id: randomUUID(), businessId: context.businessId, storeId, saleId,
      method: payment.method as any, amountMinor: payment.amountMinor, cashReceivedMinor: payment.cashReceivedMinor, reference: payment.reference
    })));
    const cashPaidMinor = normalizedPayments
      .filter((payment) => payment.method === "cash")
      .reduce((sum, payment) => sum + payment.amountMinor, 0);
    if (cashPaidMinor > 0) {
      await recordCashDrawerEventInTransaction(tx, context, storeDay.id, {
        eventType: "cash_sale", amountDeltaMinor: cashPaidMinor,
        idempotencyKey: `sale:${saleId}:cash`, referenceType: "sale", referenceId: saleId,
        occurredAt: now
      });
    }
    const journalLines: Array<{accountCode:string;debitMinor?:number;creditMinor?:number}> = normalizedPayments.map((payment) => ({
      accountCode: payment.method === "cash" ? "1000" : "1010", debitMinor: payment.amountMinor
    }));
    const netRevenueMinor = subtotal - discount;
    if (netRevenueMinor > 0) journalLines.push({ accountCode: "4000", creditMinor: netRevenueMinor });
    if (tax > 0) journalLines.push({ accountCode: "2100", creditMinor: tax });
    if (costOfGoodsSold > 0) {
      journalLines.push({ accountCode: "5000", debitMinor: costOfGoodsSold });
      journalLines.push({ accountCode: "1200", creditMinor: costOfGoodsSold });
    }
    await postJournalEntryInTransaction(tx, context, {
      idempotencyKey: `sale:${saleId}`, description: `POS sale ${receiptNumber}`,
      sourceType: "sale", sourceId: saleId, lines: journalLines
    });
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "sale.completed", entityType: "sale", entityId: saleId,
      metadata: { receiptNumber, totalMinor: total, itemCount: pricedItems.length }
    });

    return { sale, items: pricedItems.map((item) => ({ ...item, saleId })), payments: normalizedPayments, replayed: false };
  }, { behavior: "immediate" })));
}

export async function listSales(db: any, context: RetailBusinessContext, limit = 50) {
  assertPermission(context, "sales.read");
  const storeId = context.storeId;
  if (!storeId) throw new SaleValidationError("A store-scoped business context is required.");
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit) || 50));
  return db.select().from(sales).where(and(
    eq(sales.businessId, context.businessId), eq(sales.storeId, storeId)
  )).orderBy(desc(sales.createdAt)).limit(safeLimit);
}

export async function getSale(db: any, context: RetailBusinessContext, saleId: string) {
  assertPermission(context, "sales.read");
  const storeId = context.storeId;
  if (!storeId) throw new SaleValidationError("A store-scoped business context is required.");
  const [sale] = await db.select().from(sales).where(and(
    eq(sales.id, saleId), eq(sales.businessId, context.businessId), eq(sales.storeId, storeId)
  )).limit(1);
  if (!sale) return null;
  const items = await db.select().from(saleItems).where(and(
    eq(saleItems.businessId, context.businessId), eq(saleItems.storeId, storeId), eq(saleItems.saleId, saleId)
  ));
  const payments = await db.select().from(salePayments).where(and(
    eq(salePayments.businessId, context.businessId), eq(salePayments.storeId, storeId), eq(salePayments.saleId, saleId)
  ));
  return { sale, items, payments };
}
