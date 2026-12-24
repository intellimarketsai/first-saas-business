import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, like, or, sql } from "drizzle-orm";
import {
  auditEvents, inventoryBalances, inventoryMovements, productBarcodes, productCategories, products
} from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import { withSqliteWriteRetry, withStoreWriteLock } from "../../db/sqlite-retry.js";

export type RetailBusinessContext = {
  businessId: string;
  userId: string;
  storeId: string | null;
  permissions: string[];
};

export class CatalogueValidationError extends Error {
  constructor(message: string) { super(message); this.name = "CatalogueValidationError"; }
}
export class InventoryConflictError extends Error {
  constructor(message: string) { super(message); this.name = "InventoryConflictError"; }
}
export class InsufficientStockError extends Error {
  constructor() { super("The movement would make available stock negative."); this.name = "InsufficientStockError"; }
}

const BASE_UNITS = new Set(["each", "g", "kg", "ml", "l", "pack", "box", "metre"]);
const MOVEMENT_TYPES = new Set([
  "opening", "purchase_receipt", "sale", "customer_return", "supplier_return",
  "adjustment", "damage", "transfer_in", "transfer_out"
]);

export async function createProduct(db: any, context: RetailBusinessContext, input: {
  sku: string; name: string; baseUnit: string; sellingPriceMinor: number;
  costPriceMinor?: number; taxRateBps?: number; categoryId?: string | null;
  description?: string | null; barcode?: string | null;
}) {
  assertPermission(context, "products.write");
  const sku = input.sku.trim();
  const name = input.name.trim();
  const baseUnit = input.baseUnit.trim().toLowerCase();
  const barcode = input.barcode?.trim() || null;
  const costPriceMinor = input.costPriceMinor ?? 0;
  const taxRateBps = input.taxRateBps ?? 0;
  if (!sku || sku.length > 80) throw new CatalogueValidationError("SKU must be between 1 and 80 characters.");
  if (!name || name.length > 180) throw new CatalogueValidationError("Product name must be between 1 and 180 characters.");
  if (!BASE_UNITS.has(baseUnit)) throw new CatalogueValidationError("Unsupported base unit.");
  for (const [field, value] of [["selling price", input.sellingPriceMinor], ["cost price", costPriceMinor]] as const) {
    if (!Number.isSafeInteger(value) || value < 0) throw new CatalogueValidationError(`The ${field} must be a non-negative integer in paise.`);
  }
  if (!Number.isInteger(taxRateBps) || taxRateBps < 0 || taxRateBps > 10000) {
    throw new CatalogueValidationError("Tax rate must be between 0 and 10000 basis points.");
  }
  if (barcode && (barcode.length > 64 || !/^[0-9A-Za-z-]+$/.test(barcode))) {
    throw new CatalogueValidationError("Barcode must contain 1 to 64 letters, numbers or hyphens.");
  }

  return db.transaction(async (tx: any) => {
    const productId = randomUUID();
    const [product] = await tx.insert(products).values({
      id: productId, businessId: context.businessId, categoryId: input.categoryId ?? null,
      sku, name, description: input.description?.trim() || null, baseUnit,
      quantityScale: 1000000, sellingPriceMinor: input.sellingPriceMinor,
      costPriceMinor, taxRateBps
    }).returning();
    if (barcode) {
      await tx.insert(productBarcodes).values({
        id: randomUUID(), businessId: context.businessId, productId, barcode
      });
    }
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "product.created", entityType: "product", entityId: productId,
      metadata: { sku, name, baseUnit, sellingPriceMinor: input.sellingPriceMinor, taxRateBps }
    });
    return product;
  });
}

export async function recordInventoryMovement(db: any, context: RetailBusinessContext, input: {
  productId: string; movementType: string; quantityDeltaMicros: number;
  unitCostMinor?: number; idempotencyKey: string; note?: string | null;
  referenceType?: string | null; referenceId?: string | null; occurredAt?: Date;
}) {
  assertPermission(context, "inventory.write");
  const storeId = context.storeId;
  if (!storeId) throw new CatalogueValidationError("A store-scoped business context is required.");
  if (!MOVEMENT_TYPES.has(input.movementType)) throw new CatalogueValidationError("Unsupported inventory movement type.");
  if (!Number.isSafeInteger(input.quantityDeltaMicros) || input.quantityDeltaMicros === 0) {
    throw new CatalogueValidationError("Quantity delta must be a non-zero integer in millionths of the base unit.");
  }
  const unitCostMinor = input.unitCostMinor ?? 0;
  if (!Number.isSafeInteger(unitCostMinor) || unitCostMinor < 0) {
    throw new CatalogueValidationError("Unit cost must be a non-negative integer in paise.");
  }
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey || idempotencyKey.length > 160) {
    throw new CatalogueValidationError("An idempotency key of 1 to 160 characters is required.");
  }
  const positiveTypes = new Set(["opening", "purchase_receipt", "customer_return", "transfer_in"]);
  const negativeTypes = new Set(["sale", "supplier_return", "damage", "transfer_out"]);
  if (positiveTypes.has(input.movementType) && input.quantityDeltaMicros < 0) {
    throw new CatalogueValidationError("This movement type requires a positive quantity delta.");
  }
  if (negativeTypes.has(input.movementType) && input.quantityDeltaMicros > 0) {
    throw new CatalogueValidationError("This movement type requires a negative quantity delta.");
  }

  return withStoreWriteLock(storeId, () => withSqliteWriteRetry<any>(() => db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(inventoryMovements).where(and(
      eq(inventoryMovements.businessId, context.businessId),
      eq(inventoryMovements.idempotencyKey, idempotencyKey)
    )).limit(1);
    if (existing) {
      const sameRequest = existing.storeId === storeId &&
        existing.productId === input.productId &&
        existing.movementType === input.movementType &&
        existing.quantityDeltaMicros === input.quantityDeltaMicros &&
        existing.unitCostMinor === unitCostMinor &&
        existing.referenceType === (input.referenceType ?? null) &&
        existing.referenceId === (input.referenceId ?? null) &&
        existing.note === (input.note?.trim() || null);
      if (!sameRequest) throw new InventoryConflictError("The idempotency key was already used for a different movement.");
      const [balance] = await tx.select().from(inventoryBalances).where(and(
        eq(inventoryBalances.businessId, context.businessId),
        eq(inventoryBalances.storeId, storeId),
        eq(inventoryBalances.productId, input.productId)
      )).limit(1);
      return { movement: existing, balance, replayed: true };
    }

    const [product] = await tx.select({ id: products.id }).from(products).where(and(
      eq(products.id, input.productId), eq(products.businessId, context.businessId),
      eq(products.isActive, true)
    )).limit(1);
    if (!product) throw new CatalogueValidationError("The product is not active in this business.");

    const [balance] = await tx.select().from(inventoryBalances).where(and(
      eq(inventoryBalances.businessId, context.businessId),
      eq(inventoryBalances.storeId, storeId),
      eq(inventoryBalances.productId, input.productId)
    )).limit(1);
    const now = new Date();
    let updatedBalance;
    if (!balance) {
      if (input.quantityDeltaMicros < 0) throw new InsufficientStockError();
      [updatedBalance] = await tx.insert(inventoryBalances).values({
        businessId: context.businessId, storeId: storeId,
        productId: input.productId, quantityMicros: input.quantityDeltaMicros, updatedAt: now
      }).returning();
    } else {
      [updatedBalance] = await tx.update(inventoryBalances).set({
        quantityMicros: sql`${inventoryBalances.quantityMicros} + ${input.quantityDeltaMicros}`,
        updatedAt: now
      }).where(and(
        eq(inventoryBalances.businessId, context.businessId),
        eq(inventoryBalances.storeId, storeId),
        eq(inventoryBalances.productId, input.productId),
        sql`${inventoryBalances.quantityMicros} + ${input.quantityDeltaMicros} >= 0`
      )).returning();
      if (!updatedBalance) throw new InsufficientStockError();
    }

    const [movement] = await tx.insert(inventoryMovements).values({
      id: randomUUID(), businessId: context.businessId, storeId: storeId,
      productId: input.productId, movementType: input.movementType as any,
      quantityDeltaMicros: input.quantityDeltaMicros, unitCostMinor,
      referenceType: input.referenceType ?? null, referenceId: input.referenceId ?? null,
      idempotencyKey, actorUserId: context.userId, note: input.note?.trim() || null,
      occurredAt: input.occurredAt ?? now
    }).returning();
    return { movement, balance: updatedBalance, replayed: false };
  }, { behavior: "immediate" })));
}

export async function listProducts(db: any, context: RetailBusinessContext, search = "", limit = 50) {
  assertPermission(context, "products.read");
  const term = search.trim().slice(0, 100);
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit) || 50));
  const rows = await db.select().from(products).where(and(
    eq(products.businessId, context.businessId),
    eq(products.isActive, true),
    term ? or(like(products.name, `%${term}%`), like(products.sku, `%${term}%`)) : undefined
  )).orderBy(asc(products.name)).limit(safeLimit);
  return Promise.all(rows.map(async (product: { id: string }) => {
    const barcodes = await db.select({ barcode: productBarcodes.barcode }).from(productBarcodes).where(and(
      eq(productBarcodes.businessId, context.businessId),
      eq(productBarcodes.productId, product.id)
    ));
    return { ...product, barcode: barcodes[0]?.barcode ?? null };
  }));
}

export async function updateProduct(db: any, context: RetailBusinessContext, productId: string, input: {
  sku: string; name: string; baseUnit: string; sellingPriceMinor: number;
  costPriceMinor?: number; taxRateBps?: number; categoryId?: string | null;
  description?: string | null; barcode?: string | null; isActive?: boolean;
}) {
  assertPermission(context, "products.write");
  const sku = input.sku.trim();
  const name = input.name.trim();
  const baseUnit = input.baseUnit.trim().toLowerCase();
  const barcode = input.barcode?.trim() || null;
  const costPriceMinor = input.costPriceMinor ?? 0;
  const taxRateBps = input.taxRateBps ?? 0;
  if (!sku || sku.length > 80 || !name || name.length > 180) throw new CatalogueValidationError("Product SKU and name are required.");
  if (!BASE_UNITS.has(baseUnit)) throw new CatalogueValidationError("Unsupported product base unit.");
  if (!Number.isSafeInteger(input.sellingPriceMinor) || input.sellingPriceMinor < 0 ||
      !Number.isSafeInteger(costPriceMinor) || costPriceMinor < 0 ||
      !Number.isInteger(taxRateBps) || taxRateBps < 0 || taxRateBps > 10000) {
    throw new CatalogueValidationError("Product prices and tax rate are invalid.");
  }
  if (input.description && input.description.length > 1000) throw new CatalogueValidationError("Product description is too long.");
  if (barcode && barcode.length > 80) throw new CatalogueValidationError("Product barcode is too long.");

  return db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(products).where(and(
      eq(products.id, productId), eq(products.businessId, context.businessId)
    )).limit(1);
    if (!existing) throw new CatalogueValidationError("Product not found in this business.");
    const [skuOwner] = await tx.select({ id: products.id }).from(products).where(and(
      eq(products.businessId, context.businessId),
      sql`lower(${products.sku}) = ${sku.toLowerCase()}`
    )).limit(1);
    if (skuOwner && skuOwner.id !== productId) throw new InventoryConflictError("This SKU is already assigned to another product.");
    if (input.categoryId) {
      const [category] = await tx.select({ id: productCategories.id }).from(productCategories).where(and(
        eq(productCategories.id, input.categoryId), eq(productCategories.businessId, context.businessId)
      )).limit(1);
      if (!category) throw new CatalogueValidationError("Product category not found in this business.");
    }
    if (barcode) {
      const [barcodeOwner] = await tx.select().from(productBarcodes).where(and(
        eq(productBarcodes.businessId, context.businessId), eq(productBarcodes.barcode, barcode)
      )).limit(1);
      if (barcodeOwner && barcodeOwner.productId !== productId) throw new InventoryConflictError("This barcode is already assigned to another product.");
      await tx.delete(productBarcodes).where(and(
        eq(productBarcodes.businessId, context.businessId),
        eq(productBarcodes.productId, productId)
      ));
      await tx.insert(productBarcodes).values({
        id: randomUUID(), businessId: context.businessId, productId, barcode
      });
    }
    const [updated] = await tx.update(products).set({
      sku, name, baseUnit, sellingPriceMinor: input.sellingPriceMinor,
      costPriceMinor, taxRateBps, categoryId: input.categoryId ?? null,
      description: input.description?.trim() || null,
      isActive: input.isActive ?? existing.isActive, updatedAt: new Date()
    }).where(and(eq(products.id, productId), eq(products.businessId, context.businessId))).returning();
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "product.updated", entityType: "product", entityId: productId,
      metadata: { sku, name, sellingPriceMinor: input.sellingPriceMinor, isActive: updated.isActive }
    });
    const barcodes = await tx.select({ barcode: productBarcodes.barcode }).from(productBarcodes).where(and(
      eq(productBarcodes.businessId, context.businessId), eq(productBarcodes.productId, productId)
    ));
    return { ...updated, barcode: barcodes[0]?.barcode ?? null };
  });
}

export async function getInventoryBalances(db: any, context: RetailBusinessContext, productId?: string) {
  assertPermission(context, "inventory.read");
  const storeId = context.storeId;
  if (!storeId) throw new CatalogueValidationError("A store-scoped business context is required.");
  return db.select().from(inventoryBalances).where(and(
    eq(inventoryBalances.businessId, context.businessId),
    eq(inventoryBalances.storeId, storeId),
    productId ? eq(inventoryBalances.productId, productId) : undefined
  )).orderBy(asc(inventoryBalances.productId));
}

export async function listInventoryMovements(db: any, context: RetailBusinessContext, limit = 50) {
  assertPermission(context, "inventory.read");
  const storeId = context.storeId;
  if (!storeId) throw new CatalogueValidationError("A store-scoped business context is required.");
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit) || 50));
  return db.select().from(inventoryMovements).where(and(
    eq(inventoryMovements.businessId, context.businessId),
    eq(inventoryMovements.storeId, storeId)
  )).orderBy(desc(inventoryMovements.createdAt)).limit(safeLimit);
}

export async function createProductCategory(db: any, context: RetailBusinessContext, input: {
  name: string; parentCategoryId?: string | null;
}) {
  assertPermission(context, "products.write");
  const name = input.name.trim();
  if (!name || name.length > 100) throw new CatalogueValidationError("Category name must be between 1 and 100 characters.");
  if (input.parentCategoryId) {
    const [parent] = await db.select({ id: productCategories.id }).from(productCategories).where(and(
      eq(productCategories.id, input.parentCategoryId),
      eq(productCategories.businessId, context.businessId)
    )).limit(1);
    if (!parent) throw new CatalogueValidationError("Parent category does not exist in this business.");
  }
  return db.transaction(async (tx: any) => {
    const [category] = await tx.insert(productCategories).values({
      id: randomUUID(), businessId: context.businessId, name,
      parentCategoryId: input.parentCategoryId ?? null
    }).returning();
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "product_category.created", entityType: "product_category", entityId: category.id,
      metadata: { name, parentCategoryId: input.parentCategoryId ?? null }
    });
    return category;
  });
}

export async function listProductCategories(db: any, context: RetailBusinessContext) {
  assertPermission(context, "products.read");
  return db.select().from(productCategories)
    .where(eq(productCategories.businessId, context.businessId))
    .orderBy(asc(productCategories.name));
}

export async function findProductByBarcode(db: any, context: RetailBusinessContext, barcode: string) {
  assertPermission(context, "products.read");
  const value = barcode.trim();
  if (!value || value.length > 64) throw new CatalogueValidationError("A valid barcode is required.");
  const [product] = await db.select({ product: products }).from(productBarcodes)
    .innerJoin(products, and(
      eq(productBarcodes.businessId, products.businessId),
      eq(productBarcodes.productId, products.id)
    )).where(and(
      eq(productBarcodes.businessId, context.businessId),
      eq(productBarcodes.barcode, value),
      eq(products.isActive, true)
    )).limit(1);
  return product?.product ?? null;
}
