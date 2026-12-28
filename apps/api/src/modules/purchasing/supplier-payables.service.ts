import { createHash, randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  auditEvents, goodsReceipts, supplierInvoicePayments, supplierInvoices, suppliers
} from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import { withSqliteWriteRetry, withStoreWriteLock } from "../../db/sqlite-retry.js";
import type { RetailBusinessContext } from "../inventory/inventory.service.js";
import { postJournalEntryInTransaction } from "../finance/accounting.service.js";
import {
  findOpenStoreDay, recordCashDrawerEventInTransaction, StoreDayNotOpenError
} from "../operations/store-day.service.js";

const PAYMENT_METHODS = new Set(["cash", "upi", "card", "bank_transfer", "other"]);
export class SupplierPayableValidationError extends Error {
  constructor(message: string) { super(message); this.name = "SupplierPayableValidationError"; }
}
export class SupplierPayableConflictError extends Error {
  constructor(message: string) { super(message); this.name = "SupplierPayableConflictError"; }
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function createSupplierInvoice(db: any, context: RetailBusinessContext, input: {
  supplierId: string; invoiceNumber: string; totalMinor: number;
  dueDate?: string | null; goodsReceiptId?: string | null; idempotencyKey: string;
}) {
  assertPermission(context, "purchasing.manage");
  const storeId = context.storeId;
  if (!storeId) throw new SupplierPayableValidationError("A store-scoped business context is required.");
  const invoiceNumber = input.invoiceNumber.trim();
  const idempotencyKey = input.idempotencyKey.trim();
  const dueDate = input.dueDate?.trim() || null;
  const goodsReceiptId = input.goodsReceiptId?.trim() || null;
  if (!input.supplierId) throw new SupplierPayableValidationError("Supplier is required.");
  if (!invoiceNumber || invoiceNumber.length > 100) throw new SupplierPayableValidationError("Supplier invoice number is required and must be at most 100 characters.");
  if (!Number.isSafeInteger(input.totalMinor) || input.totalMinor <= 0) throw new SupplierPayableValidationError("Invoice total must be a positive integer in paise.");
  if (dueDate && !validDate(dueDate)) throw new SupplierPayableValidationError("Due date must be a valid YYYY-MM-DD date.");
  if (!idempotencyKey || idempotencyKey.length > 160) throw new SupplierPayableValidationError("An idempotency key of 1 to 160 characters is required.");
  const fingerprint = createHash("sha256").update(JSON.stringify({
    businessId: context.businessId, storeId, supplierId: input.supplierId,
    invoiceNumber, totalMinor: input.totalMinor, dueDate, goodsReceiptId
  })).digest("hex");

  return withStoreWriteLock(storeId, () => withSqliteWriteRetry<any>(() => db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(supplierInvoices).where(and(
      eq(supplierInvoices.businessId, context.businessId),
      eq(supplierInvoices.idempotencyKey, idempotencyKey)
    )).limit(1);
    if (existing) {
      if (existing.storeId !== storeId || existing.requestFingerprint !== fingerprint) {
        throw new SupplierPayableConflictError("The invoice idempotency key was already used for a different request.");
      }
      return { invoice: existing, replayed: true };
    }
    const [supplier] = await tx.select({ id: suppliers.id }).from(suppliers).where(and(
      eq(suppliers.id, input.supplierId), eq(suppliers.businessId, context.businessId),
      eq(suppliers.isActive, true)
    )).limit(1);
    if (!supplier) throw new SupplierPayableValidationError("Supplier not found or inactive in this business.");
    if (!goodsReceiptId) {
      const [unmatchedReceipt] = await tx.select({ id: goodsReceipts.id }).from(goodsReceipts).leftJoin(supplierInvoices, and(
        eq(supplierInvoices.businessId, goodsReceipts.businessId),
        eq(supplierInvoices.storeId, goodsReceipts.storeId),
        eq(supplierInvoices.goodsReceiptId, goodsReceipts.id)
      )).where(and(
        eq(goodsReceipts.businessId, context.businessId), eq(goodsReceipts.storeId, storeId),
        eq(goodsReceipts.supplierId, input.supplierId), isNull(supplierInvoices.id)
      )).limit(1);
      if (unmatchedReceipt) throw new SupplierPayableValidationError("Link this supplier invoice to its outstanding goods receipt before posting another inventory debit.");
    }
    if (goodsReceiptId) {
      const [receipt] = await tx.select({ id: goodsReceipts.id, totalCostMinor: goodsReceipts.totalCostMinor }).from(goodsReceipts).where(and(
        eq(goodsReceipts.id, goodsReceiptId), eq(goodsReceipts.businessId, context.businessId),
        eq(goodsReceipts.storeId, storeId), eq(goodsReceipts.supplierId, input.supplierId)
      )).limit(1);
      if (!receipt) throw new SupplierPayableValidationError("Linked goods receipt must belong to the selected supplier, business and store.");
      const [alreadyInvoiced] = await tx.select({ id: supplierInvoices.id }).from(supplierInvoices).where(and(
        eq(supplierInvoices.businessId, context.businessId), eq(supplierInvoices.storeId, storeId),
        eq(supplierInvoices.goodsReceiptId, goodsReceiptId)
      )).limit(1);
      if (alreadyInvoiced) throw new SupplierPayableConflictError("This goods receipt already has a supplier invoice linked.");
    }
    const [duplicate] = await tx.select({ id: supplierInvoices.id }).from(supplierInvoices).where(and(
      eq(supplierInvoices.businessId, context.businessId), eq(supplierInvoices.storeId, storeId),
      eq(supplierInvoices.supplierId, input.supplierId), eq(supplierInvoices.invoiceNumber, invoiceNumber)
    )).limit(1);
    if (duplicate) throw new SupplierPayableConflictError("This supplier invoice number has already been recorded.");
    const id = randomUUID();
    const [invoice] = await tx.insert(supplierInvoices).values({
      id, businessId: context.businessId, storeId, supplierId: input.supplierId,
      goodsReceiptId, invoiceNumber, totalMinor: input.totalMinor, dueDate,
      recordedByUserId: context.userId, idempotencyKey, requestFingerprint: fingerprint
    }).returning();
    let invoiceLines: Array<{ accountCode: string; debitMinor?: number; creditMinor?: number }> = [];
    if (goodsReceiptId) {
      const [receipt] = await tx.select({ totalCostMinor: goodsReceipts.totalCostMinor }).from(goodsReceipts).where(and(
        eq(goodsReceipts.id, goodsReceiptId), eq(goodsReceipts.businessId, context.businessId), eq(goodsReceipts.storeId, storeId)
      )).limit(1);
      if (!receipt) throw new SupplierPayableValidationError("Linked goods receipt was not found.");
      const receivedValue = receipt.totalCostMinor;
      if (receivedValue > 0) invoiceLines.push({ accountCode: "2010", debitMinor: receivedValue });
      if (input.totalMinor > receivedValue) invoiceLines.push({ accountCode: "5100", debitMinor: input.totalMinor - receivedValue });
      else if (receivedValue > input.totalMinor) invoiceLines.push({ accountCode: "5100", creditMinor: receivedValue - input.totalMinor });
      invoiceLines.push({ accountCode: "2000", creditMinor: input.totalMinor });
    } else {
      invoiceLines = [{ accountCode: "1200", debitMinor: input.totalMinor }, { accountCode: "2000", creditMinor: input.totalMinor }];
    }
    await postJournalEntryInTransaction(tx, context, {
      idempotencyKey: "supplier-invoice:" + id, description: "Supplier invoice " + invoiceNumber,
      sourceType: "supplier_invoice", sourceId: id, lines: invoiceLines
    });
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "supplier_invoice.recorded", entityType: "supplier_invoice", entityId: id,
      metadata: { supplierId: input.supplierId, invoiceNumber, totalMinor: input.totalMinor, goodsReceiptId }
    });
    return { invoice, replayed: false };
  }, { behavior: "immediate" })));
}

export async function listSupplierInvoices(db: any, context: RetailBusinessContext, limit = 50, offset = 0) {
  assertPermission(context, "purchasing.manage");
  const storeId = context.storeId;
  if (!storeId) throw new SupplierPayableValidationError("A store-scoped business context is required.");
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit) || 50));
  const safeOffset = Math.max(0, Math.min(1_000_000, Math.trunc(offset) || 0));
  const rows = await db.select({
    invoice: supplierInvoices, supplierName: suppliers.name
  }).from(supplierInvoices).innerJoin(suppliers, and(
    eq(supplierInvoices.businessId, suppliers.businessId),
    eq(supplierInvoices.supplierId, suppliers.id)
  )).where(and(
    eq(supplierInvoices.businessId, context.businessId), eq(supplierInvoices.storeId, storeId)
  )).orderBy(asc(supplierInvoices.dueDate)).limit(safeLimit).offset(safeOffset);
  if (!rows.length) return [];
  const invoiceIds = rows.map((row: { invoice: { id: string } }) => row.invoice.id);
  const paidRows = await db.select({
    supplierInvoiceId: supplierInvoicePayments.supplierInvoiceId,
    total: sql<number>`coalesce(sum(${supplierInvoicePayments.amountMinor}), 0)`
  }).from(supplierInvoicePayments).where(and(
    eq(supplierInvoicePayments.businessId, context.businessId),
    eq(supplierInvoicePayments.storeId, storeId),
    inArray(supplierInvoicePayments.supplierInvoiceId, invoiceIds)
  )).groupBy(supplierInvoicePayments.supplierInvoiceId);
  const paidByInvoice = new Map<string, number>(paidRows.map((row: { supplierInvoiceId: string; total: number }): [string, number] => [row.supplierInvoiceId, Number(row.total)]));
  return rows.map((row: { invoice: { id: string; totalMinor: number }; supplierName: string }) => {
    const paidMinor = paidByInvoice.get(row.invoice.id) ?? 0;
    return { ...row.invoice, supplierName: row.supplierName, paidMinor, balanceDueMinor: row.invoice.totalMinor - paidMinor };
  });
}

export async function recordSupplierInvoicePayment(db: any, context: RetailBusinessContext, invoiceId: string, input: {
  amountMinor: number; paymentMethod: string; idempotencyKey: string; reference?: string | null;
}) {
  assertPermission(context, "purchasing.manage");
  const storeId = context.storeId;
  if (!storeId) throw new SupplierPayableValidationError("A store-scoped business context is required.");
  const idempotencyKey = input.idempotencyKey.trim();
  const reference = input.reference?.trim() || null;
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new SupplierPayableValidationError("Payment amount must be a positive integer in paise.");
  if (!PAYMENT_METHODS.has(input.paymentMethod)) throw new SupplierPayableValidationError("Unsupported payment method.");
  if (!idempotencyKey || idempotencyKey.length > 160) throw new SupplierPayableValidationError("An idempotency key of 1 to 160 characters is required.");
  if (reference && reference.length > 160) throw new SupplierPayableValidationError("Payment reference is too long.");
  const fingerprint = createHash("sha256").update(JSON.stringify({
    businessId: context.businessId, storeId, invoiceId,
    amountMinor: input.amountMinor, paymentMethod: input.paymentMethod, reference
  })).digest("hex");

  return withStoreWriteLock(storeId, () => withSqliteWriteRetry<any>(() => db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(supplierInvoicePayments).where(and(
      eq(supplierInvoicePayments.businessId, context.businessId),
      eq(supplierInvoicePayments.idempotencyKey, idempotencyKey)
    )).limit(1);
    if (existing) {
      const same = existing.storeId === storeId && existing.supplierInvoiceId === invoiceId &&
        existing.amountMinor === input.amountMinor && existing.paymentMethod === input.paymentMethod &&
        existing.reference === reference;
      if (!same) throw new SupplierPayableConflictError("The payment idempotency key was already used for a different request.");
      return { payment: existing, replayed: true };
    }
    const [invoice] = await tx.select().from(supplierInvoices).where(and(
      eq(supplierInvoices.id, invoiceId), eq(supplierInvoices.businessId, context.businessId),
      eq(supplierInvoices.storeId, storeId)
    )).limit(1);
    if (!invoice) throw new SupplierPayableValidationError("Supplier invoice not found in this store.");
    const [paid] = await tx.select({ total: sql<number>`coalesce(sum(${supplierInvoicePayments.amountMinor}), 0)` })
      .from(supplierInvoicePayments).where(and(
        eq(supplierInvoicePayments.businessId, context.businessId),
        eq(supplierInvoicePayments.storeId, storeId),
        eq(supplierInvoicePayments.supplierInvoiceId, invoiceId)
      ));
    const paidMinor = Number(paid?.total ?? 0);
    const balanceDueMinor = invoice.totalMinor - paidMinor;
    if (input.amountMinor > balanceDueMinor) throw new SupplierPayableConflictError("Payment exceeds the remaining supplier invoice balance.");
    const storeDay = input.paymentMethod === "cash" ? await findOpenStoreDay(tx, context) : null;
    if (input.paymentMethod === "cash" && !storeDay) throw new StoreDayNotOpenError();
    const id = randomUUID();
    const [payment] = await tx.insert(supplierInvoicePayments).values({
      id, businessId: context.businessId, storeId, supplierInvoiceId: invoiceId,
      amountMinor: input.amountMinor, paymentMethod: input.paymentMethod as any,
      reference, recordedByUserId: context.userId, idempotencyKey
    }).returning();
    if (input.paymentMethod === "cash" && storeDay) {
      await recordCashDrawerEventInTransaction(tx, context, storeDay.id, {
        eventType: "cash_payout", amountDeltaMinor: -input.amountMinor,
        idempotencyKey: `supplier-payment:${id}:cash`,
        referenceType: "supplier_invoice_payment", referenceId: id,
        note: `Supplier invoice ${invoice.invoiceNumber}`
      });
    }
    await postJournalEntryInTransaction(tx, context, {
      idempotencyKey: `supplier-payment:${id}`, description: `Payment for supplier invoice ${invoice.invoiceNumber}`,
      sourceType: "supplier_invoice_payment", sourceId: id,
      lines: [
        { accountCode: "2000", debitMinor: input.amountMinor },
        { accountCode: input.paymentMethod === "cash" ? "1000" : "1010", creditMinor: input.amountMinor }
      ]
    });
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "supplier_invoice.payment_recorded", entityType: "supplier_invoice_payment", entityId: id,
      metadata: { invoiceId, amountMinor: input.amountMinor, paymentMethod: input.paymentMethod }
    });
    return { payment, balanceDueMinor: balanceDueMinor - input.amountMinor, replayed: false };
  }, { behavior: "immediate" })));
}
