import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { auditEvents, inventoryBalances, inventoryMovements, products } from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import { InventoryConflictError, InsufficientStockError } from "./inventory.service.js";
import { withSqliteWriteRetry, withStoreWriteLock } from "../../db/sqlite-retry.js";
import type { RetailBusinessContext } from "./inventory.service.js";

export class InventoryTransferValidationError extends Error {
  constructor(message: string) { super(message); this.name = "InventoryTransferValidationError"; }
}

/**
 * Atomically moves stock between two authorized stores in the same business.
 * Both ledger entries and both balance projections commit or roll back together.
 */
export async function transferInventory(db: any, source: RetailBusinessContext, destination: RetailBusinessContext, input: {
  productId: string; quantityMicros: number; idempotencyKey: string; note?: string | null;
}) {
  assertPermission(source, "inventory.write");
  assertPermission(destination, "inventory.write");
  if (!source.storeId || !destination.storeId) throw new InventoryTransferValidationError("Source and destination stores are required.");
  if (source.businessId !== destination.businessId || source.userId !== destination.userId) throw new InventoryTransferValidationError("A transfer must stay within the same business and user context.");
  if (source.storeId === destination.storeId) throw new InventoryTransferValidationError("Choose a different destination store.");
  if (!Number.isSafeInteger(input.quantityMicros) || input.quantityMicros <= 0) throw new InventoryTransferValidationError("Transfer quantity must be a positive integer in millionths of the base unit.");
  const key = input.idempotencyKey.trim();
  if (!key || key.length > 120) throw new InventoryTransferValidationError("An idempotency key of 1 to 120 characters is required.");
  const note = input.note?.trim() || null;
  if (note && note.length > 1000) throw new InventoryTransferValidationError("Transfer note is too long.");
  const transferKey = `inventory-transfer:${key}`;
  const sourceStore = source.storeId, destinationStore = destination.storeId;
  return withStoreWriteLock(sourceStore, () => withSqliteWriteRetry<any>(() => db.transaction(async (tx: any) => {
    const [existingOut] = await tx.select().from(inventoryMovements).where(and(
      eq(inventoryMovements.businessId, source.businessId),
      eq(inventoryMovements.idempotencyKey, `${transferKey}:out`)
    )).limit(1);
    if (existingOut) {
      const [existingIn] = await tx.select().from(inventoryMovements).where(and(
        eq(inventoryMovements.businessId, source.businessId),
        eq(inventoryMovements.idempotencyKey, `${transferKey}:in`)
      )).limit(1);
      const same = existingIn && existingOut.storeId === sourceStore && existingIn.storeId === destinationStore &&
        existingOut.productId === input.productId && existingIn.productId === input.productId &&
        existingOut.quantityDeltaMicros === -input.quantityMicros && existingIn.quantityDeltaMicros === input.quantityMicros &&
        existingOut.note === note && existingIn.note === note;
      if (!same) throw new InventoryConflictError("The transfer idempotency key was already used for a different transfer.");
      const [sourceBalance] = await tx.select().from(inventoryBalances).where(and(eq(inventoryBalances.businessId, source.businessId), eq(inventoryBalances.storeId, sourceStore), eq(inventoryBalances.productId, input.productId))).limit(1);
      const [destinationBalance] = await tx.select().from(inventoryBalances).where(and(eq(inventoryBalances.businessId, source.businessId), eq(inventoryBalances.storeId, destinationStore), eq(inventoryBalances.productId, input.productId))).limit(1);
      return { transferId: existingOut.referenceId, outbound: existingOut, inbound: existingIn, sourceBalance, destinationBalance, replayed: true };
    }
    const [product] = await tx.select({ id: products.id, costPriceMinor: products.costPriceMinor }).from(products).where(and(eq(products.id, input.productId), eq(products.businessId, source.businessId), eq(products.isActive, true))).limit(1);
    if (!product) throw new InventoryTransferValidationError("The product is not active in this business.");
    const [sourceBalance] = await tx.select().from(inventoryBalances).where(and(eq(inventoryBalances.businessId, source.businessId), eq(inventoryBalances.storeId, sourceStore), eq(inventoryBalances.productId, input.productId))).limit(1);
    if (!sourceBalance || sourceBalance.quantityMicros < input.quantityMicros) throw new InsufficientStockError();
    const [updatedSource] = await tx.update(inventoryBalances).set({
      quantityMicros: sql`${inventoryBalances.quantityMicros} - ${input.quantityMicros}`, updatedAt: new Date()
    }).where(and(eq(inventoryBalances.businessId, source.businessId), eq(inventoryBalances.storeId, sourceStore), eq(inventoryBalances.productId, input.productId), sql`${inventoryBalances.quantityMicros} >= ${input.quantityMicros}`)).returning();
    if (!updatedSource) throw new InsufficientStockError();
    const [destinationBalance] = await tx.select().from(inventoryBalances).where(and(eq(inventoryBalances.businessId, source.businessId), eq(inventoryBalances.storeId, destinationStore), eq(inventoryBalances.productId, input.productId))).limit(1);
    let updatedDestination;
    if (destinationBalance) {
      [updatedDestination] = await tx.update(inventoryBalances).set({
        quantityMicros: sql`${inventoryBalances.quantityMicros} + ${input.quantityMicros}`, updatedAt: new Date()
      }).where(and(eq(inventoryBalances.businessId, source.businessId), eq(inventoryBalances.storeId, destinationStore), eq(inventoryBalances.productId, input.productId))).returning();
    } else {
      [updatedDestination] = await tx.insert(inventoryBalances).values({
        businessId: source.businessId, storeId: destinationStore, productId: input.productId,
        quantityMicros: input.quantityMicros, updatedAt: new Date()
      }).returning();
    }
    const transferId = randomUUID(), now = new Date();
    const [outbound] = await tx.insert(inventoryMovements).values({
      id: randomUUID(), businessId: source.businessId, storeId: sourceStore, productId: input.productId,
      movementType: "transfer_out", quantityDeltaMicros: -input.quantityMicros, unitCostMinor: product.costPriceMinor,
      referenceType: "inventory_transfer", referenceId: transferId, idempotencyKey: `${transferKey}:out`,
      actorUserId: source.userId, note, occurredAt: now
    }).returning();
    const [inbound] = await tx.insert(inventoryMovements).values({
      id: randomUUID(), businessId: source.businessId, storeId: destinationStore, productId: input.productId,
      movementType: "transfer_in", quantityDeltaMicros: input.quantityMicros, unitCostMinor: product.costPriceMinor,
      referenceType: "inventory_transfer", referenceId: transferId, idempotencyKey: `${transferKey}:in`,
      actorUserId: source.userId, note, occurredAt: now
    }).returning();
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: source.businessId, actorUserId: source.userId,
      action: "inventory.transferred", entityType: "inventory_transfer", entityId: transferId,
      metadata: { productId: input.productId, quantityMicros: input.quantityMicros, sourceStoreId: sourceStore, destinationStoreId: destinationStore }
    });
    return { transferId, outbound, inbound, sourceBalance: updatedSource, destinationBalance: updatedDestination, replayed: false };
  }, { behavior: "immediate" })));
}
