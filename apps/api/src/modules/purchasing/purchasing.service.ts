import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import {
  auditEvents, goodsReceiptItems, goodsReceipts, inventoryBalances,
  inventoryMovements, products, storeCounters, suppliers, purchaseOrders, purchaseOrderItems
} from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import { withSqliteWriteRetry, withStoreWriteLock } from "../../db/sqlite-retry.js";
import { postJournalEntryInTransaction } from "../finance/accounting.service.js";
import type { RetailBusinessContext } from "../inventory/inventory.service.js";

const SCALE = 1_000_000n;

export class PurchaseValidationError extends Error {
  constructor(message: string) { super(message); this.name = "PurchaseValidationError"; }
}
export class PurchaseConflictError extends Error {
  constructor(message: string) { super(message); this.name = "PurchaseConflictError"; }
}

function roundHalfUp(numerator: bigint, denominator: bigint) {
  return (numerator + denominator / 2n) / denominator;
}
function safeMinor(value: bigint) {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new PurchaseValidationError("Receipt cost exceeds the supported monetary range.");
  }
  return Number(value);
}

export async function createSupplier(db: any, context: RetailBusinessContext, input: {
  name: string; phone?: string | null; email?: string | null; gstin?: string | null;
}) {
  assertPermission(context, "purchasing.manage");
  const name = input.name.trim();
  const phone = input.phone?.trim() || null;
  const email = input.email?.trim().toLowerCase() || null;
  const gstin = input.gstin?.trim().toUpperCase() || null;
  if (!name || name.length > 180) throw new PurchaseValidationError("Supplier name must be between 1 and 180 characters.");
  if (phone && phone.length > 40) throw new PurchaseValidationError("Supplier phone is too long.");
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new PurchaseValidationError("Supplier email is invalid.");
  }
  if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) {
    throw new PurchaseValidationError("GSTIN must contain 15 letters or digits.");
  }
  return db.transaction(async (tx: any) => {
    const [supplier] = await tx.insert(suppliers).values({
      id: randomUUID(), businessId: context.businessId, name, phone, email, gstin
    }).returning();
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "supplier.created", entityType: "supplier", entityId: supplier.id,
      metadata: { name }
    });
    return supplier;
  });
}

export async function listSuppliers(db: any, context: RetailBusinessContext, limit = 50, offset = 0) {
  assertPermission(context, "purchasing.manage");
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit) || 50));
  const safeOffset = Math.max(0, Math.min(1_000_000, Math.trunc(offset) || 0));
  return db.select().from(suppliers).where(and(
    eq(suppliers.businessId, context.businessId), eq(suppliers.isActive, true)
  )).orderBy(asc(suppliers.name)).limit(safeLimit).offset(safeOffset);
}

export async function receiveGoods(db: any, context: RetailBusinessContext, input: {
  supplierId: string; idempotencyKey: string; purchaseOrderId?: string | null;
  items: Array<{ productId: string; quantityMicros: number; unitCostMinor: number }>;
  receivedAt?: Date;
}) {
  assertPermission(context, "purchasing.manage");
  const storeId = context.storeId;
  if (!storeId) throw new PurchaseValidationError("A store-scoped business context is required.");
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey || idempotencyKey.length > 160) {
    throw new PurchaseValidationError("An idempotency key of 1 to 160 characters is required.");
  }
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 100) {
    throw new PurchaseValidationError("A goods receipt must contain between 1 and 100 item lines.");
  }
  const seen = new Set<string>();
  const items = input.items.map((item) => {
    if (!item.productId || seen.has(item.productId)) {
      throw new PurchaseValidationError("Each product may appear only once in a goods receipt.");
    }
    seen.add(item.productId);
    if (!Number.isSafeInteger(item.quantityMicros) || item.quantityMicros <= 0) {
      throw new PurchaseValidationError("Received quantity must be a positive integer in millionths of the base unit.");
    }
    if (!Number.isSafeInteger(item.unitCostMinor) || item.unitCostMinor < 0) {
      throw new PurchaseValidationError("Unit cost must be a non-negative integer in paise.");
    }
    return { productId: item.productId, quantityMicros: item.quantityMicros, unitCostMinor: item.unitCostMinor };
  });
  const fingerprint = createHash("sha256").update(JSON.stringify({
    businessId: context.businessId, storeId, supplierId: input.supplierId, purchaseOrderId: input.purchaseOrderId ?? null, items
  })).digest("hex");

  return withStoreWriteLock(storeId, () => withSqliteWriteRetry<any>(() => db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(goodsReceipts).where(and(
      eq(goodsReceipts.businessId, context.businessId),
      eq(goodsReceipts.idempotencyKey, idempotencyKey)
    )).limit(1);
    if (existing) {
      if (existing.storeId !== storeId || existing.requestFingerprint !== fingerprint) {
        throw new PurchaseConflictError("The idempotency key was already used for a different goods receipt.");
      }
      const existingItems = await tx.select().from(goodsReceiptItems).where(and(
        eq(goodsReceiptItems.businessId, context.businessId),
        eq(goodsReceiptItems.goodsReceiptId, existing.id)
      ));
      return { receipt: existing, items: existingItems, replayed: true };
    }

    const [supplier] = await tx.select({ id: suppliers.id }).from(suppliers).where(and(
      eq(suppliers.id, input.supplierId),
      eq(suppliers.businessId, context.businessId),
      eq(suppliers.isActive, true)
    )).limit(1);
    if (!supplier) throw new PurchaseValidationError("The supplier is not active in this business.");
    let purchaseOrder: any = null; let purchaseOrderLines: any[] = [];
    if (input.purchaseOrderId) {
      [purchaseOrder] = await tx.select().from(purchaseOrders).where(and(eq(purchaseOrders.id,input.purchaseOrderId),eq(purchaseOrders.businessId,context.businessId),eq(purchaseOrders.storeId,storeId),eq(purchaseOrders.supplierId,input.supplierId))).limit(1);
      if (!purchaseOrder || !["approved","partially_received"].includes(purchaseOrder.status)) throw new PurchaseValidationError("Goods can only be received against an approved, open purchase order for this supplier and store.");
      purchaseOrderLines = await tx.select().from(purchaseOrderItems).where(and(eq(purchaseOrderItems.businessId,context.businessId),eq(purchaseOrderItems.storeId,storeId),eq(purchaseOrderItems.purchaseOrderId,purchaseOrder.id)));
      for (const item of items) { const line=purchaseOrderLines.find((row)=>row.productId===item.productId); if(!line || item.quantityMicros>line.orderedQuantityMicros-line.receivedQuantityMicros) throw new PurchaseValidationError("Received quantity exceeds the outstanding quantity on the purchase order."); }
    }

    const pricedItems = [];
    let totalCost = 0n;
    for (const item of items) {
      const [product] = await tx.select().from(products).where(and(
        eq(products.id, item.productId),
        eq(products.businessId, context.businessId),
        eq(products.isActive, true)
      )).limit(1);
      if (!product) throw new PurchaseValidationError("A receipt item is not an active product in this business.");
      const lineCost = roundHalfUp(BigInt(item.unitCostMinor) * BigInt(item.quantityMicros), SCALE);
      const lineCostMinor = safeMinor(lineCost);
      totalCost += lineCost;
      pricedItems.push({
        id: randomUUID(), businessId: context.businessId, storeId,
        productId: product.id, productSkuSnapshot: product.sku,
        productNameSnapshot: product.name, quantityMicros: item.quantityMicros,
        unitCostMinor: item.unitCostMinor, lineCostMinor
      });
    }
    const totalCostMinor = safeMinor(totalCost);
    const now = input.receivedAt ?? new Date();
    const [counter] = await tx.insert(storeCounters).values({
      businessId: context.businessId, storeId, counterKey: "goods_receipt",
      currentValue: 1, updatedAt: now
    }).onConflictDoUpdate({
      target: [storeCounters.storeId, storeCounters.counterKey],
      set: { currentValue: sql`${storeCounters.currentValue} + 1`, updatedAt: now }
    }).returning();
    const receiptId = randomUUID();
    const receiptNumber = `GR-${String(counter.currentValue).padStart(8, "0")}`;
    const [receipt] = await tx.insert(goodsReceipts).values({
      id: receiptId, businessId: context.businessId, storeId, supplierId: input.supplierId,
      purchaseOrderId: input.purchaseOrderId ?? null, receiptNumber, receivedByUserId: context.userId, totalCostMinor,
      idempotencyKey, requestFingerprint: fingerprint, receivedAt: now
    }).returning();

    if (totalCostMinor > 0) {
      await postJournalEntryInTransaction(tx, context, {
        idempotencyKey: "goods-receipt:" + receiptId, description: "Goods receipt " + receiptNumber,
        sourceType: "goods_receipt", sourceId: receiptId,
        lines: [{ accountCode: "1200", debitMinor: totalCostMinor }, { accountCode: "2010", creditMinor: totalCostMinor }]
      });
    }

    for (const item of pricedItems) {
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
        const [updated] = await tx.update(inventoryBalances).set({
          quantityMicros: sql`${inventoryBalances.quantityMicros} + ${item.quantityMicros}`,
          updatedAt: now
        }).where(and(
          eq(inventoryBalances.businessId, context.businessId),
          eq(inventoryBalances.storeId, storeId),
          eq(inventoryBalances.productId, item.productId)
        )).returning();
        if (!updated) throw new PurchaseConflictError("Stock changed while receiving goods; retry the receipt.");
      }
      await tx.insert(inventoryMovements).values({
        id: randomUUID(), businessId: context.businessId, storeId,
        productId: item.productId, movementType: "purchase_receipt",
        quantityDeltaMicros: item.quantityMicros, unitCostMinor: item.unitCostMinor,
        referenceType: "goods_receipt", referenceId: receiptId,
        idempotencyKey: `goods_receipt:${receiptId}:${item.productId}`,
        actorUserId: context.userId, occurredAt: now
      });
    }

    if (purchaseOrder) {
      for (const received of items) { const line=purchaseOrderLines.find((row)=>row.productId===received.productId)!; line.receivedQuantityMicros+=received.quantityMicros; await tx.update(purchaseOrderItems).set({receivedQuantityMicros:line.receivedQuantityMicros}).where(and(eq(purchaseOrderItems.businessId,context.businessId),eq(purchaseOrderItems.storeId,storeId),eq(purchaseOrderItems.purchaseOrderId,purchaseOrder.id),eq(purchaseOrderItems.productId,received.productId))); }
      const complete=purchaseOrderLines.every((line)=>line.receivedQuantityMicros>=line.orderedQuantityMicros),partial=purchaseOrderLines.some((line)=>line.receivedQuantityMicros>0);
      await tx.update(purchaseOrders).set({status:complete?"received":partial?"partially_received":"approved"}).where(and(eq(purchaseOrders.id,purchaseOrder.id),eq(purchaseOrders.businessId,context.businessId),eq(purchaseOrders.storeId,storeId)));
    }
    const receiptLines = pricedItems.map((item) => ({ ...item, goodsReceiptId: receiptId }));
    await tx.insert(goodsReceiptItems).values(receiptLines);
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "inventory.goods_received", entityType: "goods_receipt", entityId: receiptId,
      metadata: { receiptNumber, supplierId: input.supplierId, totalCostMinor, itemCount: receiptLines.length }
    });
    return { receipt, items: receiptLines, replayed: false };
  }, { behavior: "immediate" })));
}

export async function listGoodsReceipts(db: any, context: RetailBusinessContext, limit = 50) {
  assertPermission(context, "purchasing.manage");
  const storeId = context.storeId;
  if (!storeId) throw new PurchaseValidationError("A store-scoped business context is required.");
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit) || 50));
  return db.select().from(goodsReceipts).where(and(
    eq(goodsReceipts.businessId, context.businessId), eq(goodsReceipts.storeId, storeId)
  )).orderBy(desc(goodsReceipts.receivedAt)).limit(safeLimit);
}

export async function getGoodsReceipt(db: any, context: RetailBusinessContext, receiptId: string) {
  assertPermission(context, "purchasing.manage");
  const storeId = context.storeId;
  if (!storeId) throw new PurchaseValidationError("A store-scoped business context is required.");
  const [receipt] = await db.select().from(goodsReceipts).where(and(
    eq(goodsReceipts.id, receiptId), eq(goodsReceipts.businessId, context.businessId),
    eq(goodsReceipts.storeId, storeId)
  )).limit(1);
  if (!receipt) return null;
  const items = await db.select().from(goodsReceiptItems).where(and(
    eq(goodsReceiptItems.businessId, context.businessId),
    eq(goodsReceiptItems.storeId, storeId),
    eq(goodsReceiptItems.goodsReceiptId, receiptId)
  ));
  return { receipt, items };
}
