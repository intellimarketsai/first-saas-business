import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { auditEvents, inventoryBalances, inventoryCountItems, inventoryCounts, inventoryMovements, products, storeCounters } from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import type { RetailBusinessContext } from "./inventory.service.js";
import { withSqliteWriteRetry, withStoreWriteLock } from "../../db/sqlite-retry.js";
import { postJournalEntryInTransaction } from "../finance/accounting.service.js";

export class InventoryCountValidationError extends Error {
  constructor(message: string) { super(message); this.name = "InventoryCountValidationError"; }
}
export class InventoryCountConflictError extends Error {
  constructor(message: string) { super(message); this.name = "InventoryCountConflictError"; }
}
function requireStore(context: RetailBusinessContext) {
  if (!context.storeId) throw new InventoryCountValidationError("A store-scoped context is required.");
  return context.storeId;
}
export async function startInventoryCount(db: any, context: RetailBusinessContext, note?: string | null) {
  assertPermission(context, "inventory.write");
  const storeId = requireStore(context);
  if (note && note.length > 1000) throw new InventoryCountValidationError("Count note cannot exceed 1000 characters.");
  return withStoreWriteLock(storeId, () => withSqliteWriteRetry(() => db.transaction(async (tx: any) => {
    const now = new Date();
    const [counter] = await tx.insert(storeCounters).values({ businessId: context.businessId, storeId, counterKey: "inventory_count", currentValue: 1, updatedAt: now })
      .onConflictDoUpdate({ target: [storeCounters.storeId, storeCounters.counterKey], set: { currentValue: sql`${storeCounters.currentValue} + 1`, updatedAt: now } }).returning();
    const countId = randomUUID();
    const countNumber = `SC-${String(counter.currentValue).padStart(8, "0")}`;
    const [count] = await tx.insert(inventoryCounts).values({ id: countId, businessId: context.businessId, storeId, countNumber, status: "draft", note: note?.trim() || null, createdByUserId: context.userId, startedAt: now }).returning();
    const catalog = await tx.select({ productId: products.id, sku: products.sku, name: products.name, quantity: sql<number>`coalesce(${inventoryBalances.quantityMicros}, 0)` })
      .from(products).leftJoin(inventoryBalances, and(eq(inventoryBalances.businessId, products.businessId), eq(inventoryBalances.storeId, storeId), eq(inventoryBalances.productId, products.id)))
      .where(and(eq(products.businessId, context.businessId), eq(products.isActive, true))).orderBy(asc(products.name));
    if (catalog.length) await tx.insert(inventoryCountItems).values(catalog.map((p: any) => ({ id: randomUUID(), businessId: context.businessId, storeId, countId, productId: p.productId, skuSnapshot: p.sku, productNameSnapshot: p.name, expectedQuantityMicros: p.quantity })));
    await tx.insert(auditEvents).values({ id: randomUUID(), businessId: context.businessId, actorUserId: context.userId, action: "inventory.count.started", entityType: "inventory_count", entityId: countId, metadata: { storeId, countNumber, itemCount: catalog.length } });
    return { count, items: catalog.map((p: any) => ({ productId: p.productId, skuSnapshot: p.sku, productNameSnapshot: p.name, expectedQuantityMicros: p.quantity, countedQuantityMicros: null, varianceMicros: null })) };
  }, { behavior: "immediate" })));
}
export async function listInventoryCounts(db: any, context: RetailBusinessContext, limit = 30) {
  assertPermission(context, "inventory.read");
  const storeId = requireStore(context);
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit) || 30));
  return db.select().from(inventoryCounts).where(and(eq(inventoryCounts.businessId, context.businessId), eq(inventoryCounts.storeId, storeId))).orderBy(desc(inventoryCounts.startedAt)).limit(safeLimit);
}
export async function getInventoryCount(db: any, context: RetailBusinessContext, countId: string) {
  assertPermission(context, "inventory.read");
  const storeId = requireStore(context);
  const [count] = await db.select().from(inventoryCounts).where(and(eq(inventoryCounts.id, countId), eq(inventoryCounts.businessId, context.businessId), eq(inventoryCounts.storeId, storeId))).limit(1);
  if (!count) return null;
  const items = await db.select().from(inventoryCountItems).where(and(eq(inventoryCountItems.businessId, context.businessId), eq(inventoryCountItems.storeId, storeId), eq(inventoryCountItems.countId, countId))).orderBy(asc(inventoryCountItems.productNameSnapshot));
  return { count, items };
}
export async function recordInventoryCountItem(db: any, context: RetailBusinessContext, countId: string, productId: string, countedQuantityMicros: number) {
  assertPermission(context, "inventory.write");
  const storeId = requireStore(context);
  if (!Number.isSafeInteger(countedQuantityMicros) || countedQuantityMicros < 0) throw new InventoryCountValidationError("Counted quantity must be a non-negative integer in millionths of the base unit.");
  return withStoreWriteLock(storeId, () => withSqliteWriteRetry(() => db.transaction(async (tx: any) => {
    const [count] = await tx.select().from(inventoryCounts).where(and(eq(inventoryCounts.id, countId), eq(inventoryCounts.businessId, context.businessId), eq(inventoryCounts.storeId, storeId))).limit(1);
    if (!count) throw new InventoryCountValidationError("Stock count was not found.");
    if (count.status !== "draft") throw new InventoryCountConflictError("Only draft stock counts can be edited.");
    const [item] = await tx.select().from(inventoryCountItems).where(and(eq(inventoryCountItems.businessId, context.businessId), eq(inventoryCountItems.storeId, storeId), eq(inventoryCountItems.countId, countId), eq(inventoryCountItems.productId, productId))).limit(1);
    if (!item) throw new InventoryCountValidationError("Product is not part of this stock count.");
    const [updated] = await tx.update(inventoryCountItems).set({ countedQuantityMicros, varianceMicros: countedQuantityMicros - item.expectedQuantityMicros, countedAt: new Date() }).where(eq(inventoryCountItems.id, item.id)).returning();
    return updated;
  }, { behavior: "immediate" })));
}
export async function completeInventoryCount(db: any, context: RetailBusinessContext, countId: string) {
  assertPermission(context, "inventory.write");
  const storeId = requireStore(context);
  return withStoreWriteLock(storeId, () => withSqliteWriteRetry(() => db.transaction(async (tx: any) => {
    const [count] = await tx.select().from(inventoryCounts).where(and(eq(inventoryCounts.id, countId), eq(inventoryCounts.businessId, context.businessId), eq(inventoryCounts.storeId, storeId))).limit(1);
    if (!count) throw new InventoryCountValidationError("Stock count was not found.");
    if (count.status === "completed") return { count, replayed: true };
    if (count.status !== "draft") throw new InventoryCountConflictError("Only draft stock counts can be completed.");
    const items = await tx.select().from(inventoryCountItems).where(and(eq(inventoryCountItems.businessId, context.businessId), eq(inventoryCountItems.storeId, storeId), eq(inventoryCountItems.countId, countId)));
    if (!items.length) throw new InventoryCountValidationError("This stock count has no active products.");
    if (items.some((item: any) => item.countedQuantityMicros === null)) throw new InventoryCountValidationError("Enter a counted quantity for every product before completing the stock count.");
    for (const item of items) {
      const [balance] = await tx.select().from(inventoryBalances).where(and(eq(inventoryBalances.businessId, context.businessId), eq(inventoryBalances.storeId, storeId), eq(inventoryBalances.productId, item.productId))).limit(1);
      const current = balance?.quantityMicros ?? 0;
      if (current !== item.expectedQuantityMicros) throw new InventoryCountConflictError("Stock changed after this count started. Start a fresh count to avoid overwriting intervening sales or receipts.");
      const variance = (item.countedQuantityMicros as number) - current;
      if (!variance) continue;
      const now = new Date();
      if (!balance) await tx.insert(inventoryBalances).values({ businessId: context.businessId, storeId, productId: item.productId, quantityMicros: variance, updatedAt: now });
      else await tx.update(inventoryBalances).set({ quantityMicros: item.countedQuantityMicros, updatedAt: now }).where(and(eq(inventoryBalances.businessId, context.businessId), eq(inventoryBalances.storeId, storeId), eq(inventoryBalances.productId, item.productId)));
      const [product] = await tx.select({ costPriceMinor: products.costPriceMinor }).from(products).where(and(eq(products.id, item.productId), eq(products.businessId, context.businessId))).limit(1);
      if (!product) throw new InventoryCountValidationError("A counted product is no longer available in this business.");
      const unitCostMinor = product.costPriceMinor;
      const adjustmentValue = (BigInt(unitCostMinor) * BigInt(Math.abs(variance)) + 500_000n) / 1_000_000n;
      if (adjustmentValue > BigInt(Number.MAX_SAFE_INTEGER)) throw new InventoryCountValidationError("Inventory adjustment exceeds the supported integer-paise range.");
      const valueMinor = Number(adjustmentValue);
      const movementId = randomUUID();
      await tx.insert(inventoryMovements).values({ id: movementId, businessId: context.businessId, storeId, productId: item.productId, movementType: "adjustment", quantityDeltaMicros: variance, unitCostMinor, referenceType: "inventory_count", referenceId: countId, idempotencyKey: "stock_count:" + countId + ":" + item.productId, actorUserId: context.userId, note: "Physical count " + count.countNumber, occurredAt: now });
      if (valueMinor > 0) await postJournalEntryInTransaction(tx, context, {
        idempotencyKey: "inventory-count:" + countId + ":" + item.productId, description: "Stock count variance " + count.countNumber,
        sourceType: "inventory_count", sourceId: countId,
        lines: variance > 0 ? [{ accountCode: "1200", debitMinor: valueMinor }, { accountCode: "5050", creditMinor: valueMinor }] : [{ accountCode: "5050", debitMinor: valueMinor }, { accountCode: "1200", creditMinor: valueMinor }]
      });
      await tx.update(inventoryCountItems).set({ varianceMicros: variance }).where(eq(inventoryCountItems.id, item.id));
    }
    const now = new Date();
    const [completed] = await tx.update(inventoryCounts).set({ status: "completed", completedByUserId: context.userId, completedAt: now }).where(and(eq(inventoryCounts.id, countId), eq(inventoryCounts.status, "draft"))).returning();
    await tx.insert(auditEvents).values({ id: randomUUID(), businessId: context.businessId, actorUserId: context.userId, action: "inventory.count.completed", entityType: "inventory_count", entityId: countId, metadata: { storeId, countNumber: count.countNumber, itemCount: items.length, adjustedItems: items.filter((item: any) => item.countedQuantityMicros !== item.expectedQuantityMicros).length } });
    return { count: completed, replayed: false };
  }, { behavior: "immediate" })));
}
