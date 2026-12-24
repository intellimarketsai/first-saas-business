import { randomUUID } from "node:crypto";
import { and, asc, eq, lte, sql } from "drizzle-orm";
import { auditEvents, inventoryBalances, inventoryReorderLevels, products } from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import type { RetailBusinessContext } from "./inventory.service.js";

export class InventoryReorderValidationError extends Error {
  constructor(message: string) { super(message); this.name = "InventoryReorderValidationError"; }
}

export async function setInventoryReorderLevel(db: any, context: RetailBusinessContext, input: {
  productId: string; reorderPointMicros: number; reorderQuantityMicros?: number;
}) {
  assertPermission(context, "inventory.write");
  if (!context.storeId) throw new InventoryReorderValidationError("A store-scoped context is required.");
  const reorderQuantityMicros = input.reorderQuantityMicros ?? 0;
  for (const [label, value] of [["Reorder point", input.reorderPointMicros], ["Reorder quantity", reorderQuantityMicros]] as const) {
    if (!Number.isSafeInteger(value) || value < 0) throw new InventoryReorderValidationError(`${label} must be a non-negative integer in millionths of the base unit.`);
  }
  const [product] = await db.select({ id: products.id }).from(products).where(and(
    eq(products.id, input.productId), eq(products.businessId, context.businessId), eq(products.isActive, true)
  )).limit(1);
  if (!product) throw new InventoryReorderValidationError("The product is not active in this business.");
  const now = new Date();
  const [level] = await db.insert(inventoryReorderLevels).values({
    id: randomUUID(), businessId: context.businessId, storeId: context.storeId, productId: input.productId,
    reorderPointMicros: input.reorderPointMicros, reorderQuantityMicros, updatedByUserId: context.userId,
    createdAt: now, updatedAt: now
  }).onConflictDoUpdate({
    target: [inventoryReorderLevels.businessId, inventoryReorderLevels.storeId, inventoryReorderLevels.productId],
    set: { reorderPointMicros: input.reorderPointMicros, reorderQuantityMicros, updatedByUserId: context.userId, updatedAt: now }
  }).returning();
  await db.insert(auditEvents).values({
    id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
    action: "inventory.reorder_level.updated", entityType: "inventory_reorder_level", entityId: level.id,
    metadata: { storeId: context.storeId, productId: input.productId, reorderPointMicros: input.reorderPointMicros, reorderQuantityMicros }
  });
  return level;
}

export async function listLowStockProducts(db: any, context: RetailBusinessContext) {
  assertPermission(context, "inventory.read");
  if (!context.storeId) throw new InventoryReorderValidationError("A store-scoped context is required.");
  const rows = await db.select({
    productId: products.id, sku: products.sku, name: products.name, baseUnit: products.baseUnit,
    quantityMicros: sql<number>`coalesce(${inventoryBalances.quantityMicros}, 0)`,
    reorderPointMicros: inventoryReorderLevels.reorderPointMicros,
    reorderQuantityMicros: inventoryReorderLevels.reorderQuantityMicros
  }).from(inventoryReorderLevels)
    .innerJoin(products, and(eq(products.businessId, inventoryReorderLevels.businessId), eq(products.id, inventoryReorderLevels.productId)))
    .leftJoin(inventoryBalances, and(
      eq(inventoryBalances.businessId, inventoryReorderLevels.businessId),
      eq(inventoryBalances.storeId, inventoryReorderLevels.storeId),
      eq(inventoryBalances.productId, inventoryReorderLevels.productId)
    )).where(and(
      eq(inventoryReorderLevels.businessId, context.businessId),
      eq(inventoryReorderLevels.storeId, context.storeId),
      eq(products.isActive, true),
      lte(sql`coalesce(${inventoryBalances.quantityMicros}, 0)`, inventoryReorderLevels.reorderPointMicros)
    )).orderBy(asc(products.name));
  return rows;
}
