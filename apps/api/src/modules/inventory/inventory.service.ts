import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import {
  auditEvents, inventoryBalances, inventoryMovements, productBarcodes, productCategories, products
} from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import { withSqliteWriteRetry, withStoreWriteLock } from "../../db/sqlite-retry.js";
import { postJournalEntryInTransaction } from "../finance/accounting.service.js";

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

function getImportErrorMessage(error: unknown): string {
  const messages: string[] = [];
  let current: unknown = error;
  while (current && typeof current === "object") {
    const candidate = current as { message?: unknown; cause?: unknown };
    if (typeof candidate.message === "string" && !messages.includes(candidate.message)) {
      messages.push(candidate.message);
    }
    current = candidate.cause;
  }
  return messages.join(": ") || "Import row failed.";
}

const BASE_UNITS = new Set(["each", "g", "kg", "ml", "l", "pack", "box", "metre"]);
const MOVEMENT_TYPES = new Set([
  "opening", "purchase_receipt", "sale", "customer_return", "supplier_return",
  "adjustment", "damage", "transfer_in", "transfer_out"
]);

export type ProductInput = { sku: string; name: string; baseUnit: string; sellingPriceMinor: number; costPriceMinor?: number; taxRateBps?: number; categoryId?: string | null; description?: string | null; brand?: string | null; hsnCode?: string | null; mrpMinor?: number | null; barcode?: string | null; barcodes?: string[] };
function normalizeProductBarcodes(input: ProductInput) {
  const values = input.barcodes ?? (input.barcode ? [input.barcode] : []);
  const result = [...new Set(values.map(value => value.trim()).filter(Boolean))];
  if (result.length > 20 || result.some(value => value.length > 64 || !/^[0-9A-Za-z-]+$/.test(value))) throw new CatalogueValidationError("A product can have up to 20 barcodes; each must contain 1 to 64 letters, numbers or hyphens.");
  return result;
}
function validateProductInput(input: ProductInput) {
  const sku = input.sku.trim().toUpperCase(), name = input.name.trim(), baseUnit = input.baseUnit.trim().toLowerCase();
  const costPriceMinor = input.costPriceMinor ?? 0, taxRateBps = input.taxRateBps ?? 0, barcodes = normalizeProductBarcodes(input), brand = input.brand?.trim() || null, hsnCode = input.hsnCode?.trim() || null, mrpMinor = input.mrpMinor ?? null;
  if (!sku || sku.length > 80) throw new CatalogueValidationError("SKU must be between 1 and 80 characters.");
  if (!name || name.length > 180) throw new CatalogueValidationError("Product name must be between 1 and 180 characters.");
  if (!BASE_UNITS.has(baseUnit)) throw new CatalogueValidationError("Unsupported base unit.");
  for (const [field, value] of [["selling price", input.sellingPriceMinor], ["cost price", costPriceMinor]] as const) if (!Number.isSafeInteger(value) || value < 0) throw new CatalogueValidationError(`The ${field} must be a non-negative integer in paise.`);
  if (!Number.isInteger(taxRateBps) || taxRateBps < 0 || taxRateBps > 10000) throw new CatalogueValidationError("Tax rate must be between 0 and 10000 basis points.");
  if (input.description && input.description.length > 1000) throw new CatalogueValidationError("Product description is too long.");
  if (brand && brand.length > 120) throw new CatalogueValidationError("Brand must be 120 characters or fewer.");
  if (hsnCode && !/^(?:[0-9]{4}|[0-9]{6}|[0-9]{8})$/.test(hsnCode)) throw new CatalogueValidationError("HSN code must contain 4, 6 or 8 digits.");
  if (mrpMinor !== null && (!Number.isSafeInteger(mrpMinor) || mrpMinor < input.sellingPriceMinor)) throw new CatalogueValidationError("MRP cannot be below the selling price.");
  return { sku, name, baseUnit, costPriceMinor, taxRateBps, barcodes, brand, hsnCode, mrpMinor };
}
async function assertCatalogueReferences(tx: any, businessId: string, categoryId: string | null | undefined, sku: string, barcodes: string[], excludeProductId?: string) {
  const [skuOwner] = await tx.select({ id: products.id }).from(products).where(and(eq(products.businessId, businessId), sql`lower(${products.sku}) = ${sku.toLowerCase()}`)).limit(1);
  if (skuOwner && skuOwner.id !== excludeProductId) throw new InventoryConflictError("This SKU is already assigned to another product.");
  if (categoryId) {
    const [category] = await tx.select({ id: productCategories.id }).from(productCategories).where(and(eq(productCategories.id, categoryId), eq(productCategories.businessId, businessId), eq(productCategories.isActive, true))).limit(1);
    if (!category) throw new CatalogueValidationError("Select an active category belonging to this business.");
  }
  for (const barcode of barcodes) {
    const [owner] = await tx.select({ id: productBarcodes.productId }).from(productBarcodes).where(and(eq(productBarcodes.businessId, businessId), eq(productBarcodes.barcode, barcode))).limit(1);
    if (owner && owner.id !== excludeProductId) throw new InventoryConflictError("A barcode is already assigned to another product.");
  }
}

export async function createProduct(db: any, context: RetailBusinessContext, input: ProductInput) {
  assertPermission(context, "products.write");
  const { sku, name, baseUnit, costPriceMinor, taxRateBps, barcodes, brand, hsnCode, mrpMinor } = validateProductInput(input);
  return db.transaction(async (tx: any) => {
    await assertCatalogueReferences(tx, context.businessId, input.categoryId, sku, barcodes);
    const productId = randomUUID();
    const [product] = await tx.insert(products).values({ id: productId, businessId: context.businessId, categoryId: input.categoryId ?? null, sku, name, description: input.description?.trim() || null, baseUnit, quantityScale: 1000000, sellingPriceMinor: input.sellingPriceMinor, costPriceMinor, taxRateBps, brand, hsnCode, mrpMinor }).returning();
    if (barcodes.length) await tx.insert(productBarcodes).values(barcodes.map(barcode => ({ id: randomUUID(), businessId: context.businessId, productId, barcode })));
    await tx.insert(auditEvents).values({ id: randomUUID(), businessId: context.businessId, actorUserId: context.userId, action: "product.created", entityType: "product", entityId: productId, metadata: { sku, name, baseUnit, sellingPriceMinor: input.sellingPriceMinor, taxRateBps, barcodeCount: barcodes.length } });
    return { ...product, barcode: barcodes[0] ?? null, barcodes };
  });
}

export async function importProducts(db: any, context: RetailBusinessContext, items: ProductInput[]) {
  assertPermission(context, "products.write");
  if (!Array.isArray(items) || items.length < 1 || items.length > 200) throw new CatalogueValidationError("Import must contain between 1 and 200 products per batch.");
  const results: Array<{ row: number; status: "created" | "error"; productId?: string; message?: string }> = [];
  for (let index = 0; index < items.length; index++) {
    try { const product = await createProduct(db, context, items[index]); results.push({ row: index + 1, status: "created", productId: product.id }); }
    catch (error) { results.push({ row: index + 1, status: "error", message: error instanceof Error ? error.message : "Import row failed." }); }
  }
  return { total: items.length, imported: results.filter(row => row.status === "created").length, failed: results.filter(row => row.status === "error").length, results };
}

const CSV_UNIT_ALIASES = new Set(["pcs", "pc", "piece", "pieces", "nos", "no", "unit", "units", "pkt", "pack"]);
export function normalizeCsvImportUnit(value: string) {
  const unit = value.trim().toLowerCase();
  return CSV_UNIT_ALIASES.has(unit) ? "each" : unit;
}
export type ProductImportRow = ProductInput & { openingStockMicros?: number; sourceRow?: number; categoryName?: string | null; _conversionError?: string };
export async function importProductsWithOpeningStock(db: any, context: RetailBusinessContext, items: ProductImportRow[]) {
  assertPermission(context, "products.write");
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) {
    throw new CatalogueValidationError("Import must contain between 1 and 100 products per batch.");
  }

  const client = db.$client;
  if (!client || typeof client.execute !== "function" || typeof client.batch !== "function") {
    throw new CatalogueValidationError("The database driver does not support atomic libSQL batch writes.");
  }
  const categoryKey = (name: string) => name.trim().toLowerCase();
  const rowResults: Array<{ row: number; status: "created" | "skipped_duplicate" | "error"; productId?: string; message?: string } | null> = items.map(() => null);
  const normalizedRows: Array<{ index: number; row: number; item: ProductImportRow; product: ReturnType<typeof validateProductInput>; categoryName: string | null; categoryId: string | null; stockMicros: number; valueMinor: number }> = [];
  const skuSet = new Set<string>();
  const barcodeSet = new Set<string>();

  // Three bounded reference reads for the whole request: categories, the two
  // opening-stock ledger accounts, and all existing tenant SKUs/barcodes.
  const needsOpeningJournal = items.some(item => (item.openingStockMicros ?? 0) > 0);
  const [categoryResult, accountResult, catalogueResult] = await Promise.all([
    client.execute({ sql: "SELECT id, name, is_active FROM product_categories WHERE business_id = ?", args: [context.businessId] }),
    needsOpeningJournal
      ? client.execute({ sql: "SELECT id, code, is_active FROM ledger_accounts WHERE business_id = ? AND code IN ('1200', '3005')", args: [context.businessId] })
      : Promise.resolve({ rows: [] }),
    client.execute({
      sql: "SELECT lower(p.sku) AS sku, pb.barcode AS barcode FROM products p LEFT JOIN product_barcodes pb ON pb.business_id = p.business_id AND pb.product_id = p.id WHERE p.business_id = ?",
      args: [context.businessId]
    })
  ]);

  const categoryIds = new Map<string, { id: string; active: boolean }>();
  for (const raw of categoryResult.rows as any[]) {
    const key = categoryKey(String(raw.name ?? ""));
    if (key) categoryIds.set(key, { id: String(raw.id), active: Number(raw.is_active) === 1 });
  }
  const accountMap = new Map<string, { id: string; active: boolean }>();
  for (const raw of accountResult.rows as any[]) accountMap.set(String(raw.code), { id: String(raw.id), active: Number(raw.is_active) === 1 });
  const existingSkus = new Set<string>();
  const existingBarcodes = new Set<string>();
  for (const raw of catalogueResult.rows as any[]) {
    if (raw.sku !== null && raw.sku !== undefined) existingSkus.add(String(raw.sku).toLowerCase());
    if (raw.barcode !== null && raw.barcode !== undefined) existingBarcodes.add(String(raw.barcode));
  }

  const plannedCategories = new Map<string, { id: string; name: string }>();
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const row = Number.isSafeInteger(item.sourceRow) && (item.sourceRow as number) > 0 ? item.sourceRow as number : index + 1;
    try {
      if (item._conversionError) throw new CatalogueValidationError(item._conversionError);
      const stockMicros = item.openingStockMicros ?? 0;
      if (!Number.isSafeInteger(stockMicros) || stockMicros < 0) {
        throw new CatalogueValidationError("Opening stock must be a non-negative quantity with up to 6 decimal places.");
      }
      if (stockMicros > 0 && (!context.storeId || (item.costPriceMinor ?? 0) <= 0)) {
        throw new CatalogueValidationError("Opening stock requires a selected store and a positive cost price.");
      }
      const normalizedUnit = normalizeCsvImportUnit(item.baseUnit);
      const categoryName = item.categoryName?.trim() || null;
      let categoryId = item.categoryId ?? null;
      if (categoryName) {
        if (categoryName.length > 100) throw new CatalogueValidationError("Category name must be 100 characters or fewer.");
        const key = categoryKey(categoryName);
        const existing = categoryIds.get(key);
        if (existing && !existing.active) throw new CatalogueValidationError("This category exists but is inactive. Activate it before importing products.");
        if (!existing && !plannedCategories.has(key)) plannedCategories.set(key, { id: randomUUID(), name: categoryName });
        categoryId = existing?.id ?? plannedCategories.get(key)!.id;
      } else if (categoryId) {
        const existing = [...categoryIds.values()].find(category => category.id === categoryId);
        if (!existing?.active) throw new CatalogueValidationError("Select an active category belonging to this business.");
      }
      const product = validateProductInput({ ...item, baseUnit: normalizedUnit, categoryId });
      const skuKey = product.sku.toLowerCase();
      if (existingSkus.has(skuKey) || skuSet.has(skuKey)) {
        rowResults[index] = { row, status: "skipped_duplicate", message: "This SKU is already assigned to another product." };
        continue;
      }
      const duplicateBarcode = product.barcodes.find(barcode => existingBarcodes.has(barcode) || barcodeSet.has(barcode));
      if (duplicateBarcode) {
        rowResults[index] = { row, status: "skipped_duplicate", message: "A barcode is already assigned to another product." };
        continue;
      }
      if (stockMicros > 0) {
        for (const code of ["1200", "3005"]) {
          const account = accountMap.get(code);
          if (account && !account.active) throw new CatalogueValidationError("Required opening-stock ledger account " + code + " is inactive.");
        }
      }
      const value = stockMicros > 0
        ? (BigInt(item.costPriceMinor ?? 0) * BigInt(stockMicros) + 500_000n) / 1_000_000n
        : 0n;
      if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new CatalogueValidationError("Inventory valuation exceeds the supported integer-paise range.");
      skuSet.add(skuKey);
      for (const barcode of product.barcodes) barcodeSet.add(barcode);
      normalizedRows.push({ index, row, item, product, categoryName, categoryId, stockMicros, valueMinor: Number(value) });
    } catch (error) {
      rowResults[index] = { row, status: "error", message: getImportErrorMessage(error) };
    }
  }

  if (normalizedRows.length) {
    const statements: Array<{ sql: string; args: any[] }> = [];
    const now = Date.now();
    const storeId = context.storeId;

    // Add only the two accounts needed by opening-stock valuation. Journal
    // lines resolve account IDs by business + code inside the same atomic batch.
    if (needsOpeningJournal) {
      const missingAccounts = [
        { code: "1200", name: "Inventory Asset", type: "asset", normal: "debit" },
        { code: "3005", name: "Opening Balance Equity", type: "equity", normal: "credit" }
      ].filter(account => !accountMap.has(account.code));
      if (missingAccounts.length) {
        const values = missingAccounts.map(() => "(?, ?, ?, ?, ?, ?, 1, 1)").join(", ");
        // Keep the account rows in a single INSERT; account IDs are looked up by code below.
        statements.push({
          sql: "INSERT INTO ledger_accounts (id, business_id, code, name, account_type, normal_balance, is_system, is_active) VALUES " + values + " ON CONFLICT(business_id, code) DO NOTHING",
          args: missingAccounts.flatMap(account => [randomUUID(), context.businessId, account.code, account.name, account.type, account.normal])
        });
      }
    }

    for (const entry of normalizedRows) {
      const { item, product, categoryName, categoryId, stockMicros, valueMinor } = entry;
      const productId = randomUUID();
      const existingCategory = categoryName ? categoryIds.get(categoryKey(categoryName)) : undefined;
      const plannedCategory = categoryName ? plannedCategories.get(categoryKey(categoryName)) : undefined;
      const categoryExpression = existingCategory?.id || (!categoryName && categoryId)
        ? "?"
        : plannedCategory
          ? "(SELECT id FROM product_categories WHERE business_id = ? AND lower(name) = ? AND is_active = 1 LIMIT 1)"
          : "NULL";
      const productArgs: any[] = [productId, context.businessId];
      if (existingCategory?.id) productArgs.push(existingCategory.id);
      else if (!categoryName && categoryId) productArgs.push(categoryId);
      else if (plannedCategory) productArgs.push(context.businessId, categoryKey(categoryName!));
      productArgs.push(product.sku, product.name, item.description?.trim() || null, product.brand, product.hsnCode,
        product.mrpMinor, product.baseUnit, 1_000_000, item.sellingPriceMinor, product.costPriceMinor, product.taxRateBps);
      statements.push({
        sql: "INSERT INTO products (id, business_id, category_id, sku, name, description, brand, hsn_code, mrp_minor, base_unit, quantity_scale, selling_price_minor, cost_price_minor, tax_rate_bps) VALUES (?, ?, " + categoryExpression + ", ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        args: productArgs
      });
      if (product.barcodes.length) {
        const barcodeValues = product.barcodes.map(() => "(?, ?, ?, ?)").join(", ");
        statements.push({
          sql: "INSERT INTO product_barcodes (id, business_id, product_id, barcode) VALUES " + barcodeValues,
          args: product.barcodes.flatMap(barcode => [randomUUID(), context.businessId, productId, barcode])
        });
      }
      statements.push({
        sql: "INSERT INTO audit_events (id, business_id, actor_user_id, action, entity_type, entity_id, metadata) VALUES (?, ?, ?, 'product.created', 'product', ?, ?)",
        args: [randomUUID(), context.businessId, context.userId, productId, JSON.stringify({
          sku: product.sku, name: product.name, baseUnit: product.baseUnit,
          sellingPriceMinor: item.sellingPriceMinor, taxRateBps: product.taxRateBps,
          barcodeCount: product.barcodes.length, source: "csv_import"
        })]
      });

      if (stockMicros > 0) {
        if (!storeId) throw new CatalogueValidationError("A store-scoped context is required for opening stock.");
        const movementId = randomUUID();
        const movementKey = "csv-opening:" + movementId;
        const journalKey = "inventory-movement:" + movementId;
        const entryDate = new Date(now).toISOString().slice(0, 10);
        const lines = [
          { accountCode: "1200", debitMinor: valueMinor, creditMinor: 0, description: null },
          { accountCode: "3005", debitMinor: 0, creditMinor: valueMinor, description: null }
        ];
        const fingerprint = createHash("sha256").update(JSON.stringify({
          businessId: context.businessId, storeId, entryDate, description: "Opening inventory valuation",
          sourceType: "inventory_movement", sourceId: movementId, lines, reversalOfId: null
        })).digest("hex");
        statements.push({
          sql: "INSERT INTO inventory_balances (business_id, store_id, product_id, quantity_micros, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(store_id, product_id) DO UPDATE SET quantity_micros = inventory_balances.quantity_micros + excluded.quantity_micros, updated_at = excluded.updated_at",
          args: [context.businessId, storeId, productId, stockMicros, now]
        });
        statements.push({
          sql: "INSERT INTO inventory_movements (id, business_id, store_id, product_id, movement_type, quantity_delta_micros, unit_cost_minor, reference_type, reference_id, idempotency_key, actor_user_id, note, occurred_at) VALUES (?, ?, ?, ?, 'opening', ?, ?, 'product_csv_import', ?, ?, ?, 'Opening stock CSV import', ?)",
          args: [movementId, context.businessId, storeId, productId, stockMicros, product.costPriceMinor, productId, movementKey, context.userId, now]
        });
        if (valueMinor > 0) {
          statements.push({
            sql: "INSERT INTO store_counters (business_id, store_id, counter_key, current_value, updated_at) VALUES (?, ?, 'journal_entry', 1, ?) ON CONFLICT(store_id, counter_key) DO UPDATE SET current_value = store_counters.current_value + 1, updated_at = excluded.updated_at",
            args: [context.businessId, storeId, now]
          });
          const journalId = randomUUID();
          statements.push({
            sql: "INSERT INTO journal_entries (id, business_id, store_id, entry_number, entry_date, description, source_type, source_id, reversal_of_id, idempotency_key, request_fingerprint, created_by_user_id) VALUES (?, ?, ?, 'JE-' || printf('%08d', (SELECT current_value FROM store_counters WHERE store_id = ? AND counter_key = 'journal_entry')), ?, 'Opening inventory valuation', 'inventory_movement', ?, NULL, ?, ?, ?)",
            args: [journalId, context.businessId, storeId, storeId, entryDate, movementId, journalKey, fingerprint, context.userId]
          });
          statements.push({
            sql: "INSERT INTO journal_lines (id, business_id, store_id, journal_entry_id, account_id, description, debit_minor, credit_minor) VALUES (?, ?, ?, ?, (SELECT id FROM ledger_accounts WHERE business_id = ? AND code = '1200' AND is_active = 1), NULL, ?, 0), (?, ?, ?, ?, (SELECT id FROM ledger_accounts WHERE business_id = ? AND code = '3005' AND is_active = 1), NULL, 0, ?)",
            args: [randomUUID(), context.businessId, storeId, journalId, context.businessId, valueMinor,
              randomUUID(), context.businessId, storeId, journalId, context.businessId, valueMinor]
          });
        }
      }
      rowResults[entry.index] = { row: entry.row, status: "created", productId };
    }

    try {
      await withStoreWriteLock(context.storeId ?? context.businessId, () =>
        withSqliteWriteRetry(async () => {
          // Categories are shared CSV reference data, not per-product data.
          // Commit them separately so a product/journal batch rollback cannot
          // remove the category that should remain available for later imports.
          for (const category of plannedCategories.values()) {
            await client.execute({
              sql: "INSERT INTO product_categories (id, business_id, name, parent_category_id) VALUES (?, ?, ?, NULL) ON CONFLICT DO NOTHING",
              args: [category.id, context.businessId, category.name]
            });
            await client.execute({
              sql: "INSERT INTO audit_events (id, business_id, actor_user_id, action, entity_type, entity_id, metadata) SELECT ?, ?, ?, 'product_category.created', 'product_category', ?, ? WHERE EXISTS (SELECT 1 FROM product_categories WHERE id = ? AND business_id = ?)",
              args: [randomUUID(), context.businessId, context.userId, category.id, JSON.stringify({ name: category.name, source: "csv_import" }), category.id, context.businessId]
            });
          }
          await client.batch(statements, "write");
        })
      );
    } catch (error) {
      const message = getImportErrorMessage(error);
      for (const entry of normalizedRows) {
        rowResults[entry.index] = { row: entry.row, status: "error", message };
      }
    }
  }

  const results = rowResults.map((result, index) => result ?? ({
    row: Number.isSafeInteger(items[index].sourceRow) && (items[index].sourceRow as number) > 0 ? items[index].sourceRow as number : index + 1,
    status: "error" as const, message: "Import row was not processed."
  }));
  return {
    total: items.length,
    created: results.filter(result => result.status === "created").length,
    skipped: results.filter(result => result.status === "skipped_duplicate").length,
    failed: results.filter(result => result.status === "error").length,
    results
  };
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

    const [product] = await tx.select({ id: products.id, costPriceMinor: products.costPriceMinor }).from(products).where(and(
      eq(products.id, input.productId), eq(products.businessId, context.businessId),
      eq(products.isActive, true)
    )).limit(1);
    if (!product) throw new CatalogueValidationError("The product is not active in this business.");

    const [balance] = await tx.select().from(inventoryBalances).where(and(
      eq(inventoryBalances.businessId, context.businessId),
      eq(inventoryBalances.storeId, storeId),
      eq(inventoryBalances.productId, input.productId)
    )).limit(1);
    const effectiveUnitCostMinor = input.unitCostMinor ?? product.costPriceMinor;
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
      quantityDeltaMicros: input.quantityDeltaMicros, unitCostMinor: effectiveUnitCostMinor,
      referenceType: input.referenceType ?? null, referenceId: input.referenceId ?? null,
      idempotencyKey, actorUserId: context.userId, note: input.note?.trim() || null,
      occurredAt: input.occurredAt ?? now
    }).returning();
    if (["opening", "damage", "adjustment"].includes(input.movementType)) {
      const movementValue = (BigInt(effectiveUnitCostMinor) * BigInt(Math.abs(input.quantityDeltaMicros)) + 500_000n) / 1_000_000n;
      if (movementValue > BigInt(Number.MAX_SAFE_INTEGER)) throw new CatalogueValidationError("Inventory valuation exceeds the supported integer-paise range.");
      const valueMinor = Number(movementValue);
      if (valueMinor > 0) {
        const isOpeningBalanceAdjustment = input.movementType === "adjustment" &&
          input.quantityDeltaMicros > 0 &&
          /\b(?:opening\s+(?:stock|balance|inventory)|initial\s+stock)\b/i.test(input.note?.trim() ?? "");
        const lines = input.movementType === "opening" || isOpeningBalanceAdjustment
          ? [{ accountCode: "1200", debitMinor: valueMinor }, { accountCode: "3005", creditMinor: valueMinor }]
          : input.movementType === "damage"
            ? [{ accountCode: "6100", debitMinor: valueMinor }, { accountCode: "1200", creditMinor: valueMinor }]
            : input.quantityDeltaMicros > 0
              ? [{ accountCode: "1200", debitMinor: valueMinor }, { accountCode: "5050", creditMinor: valueMinor }]
              : [{ accountCode: "5050", debitMinor: valueMinor }, { accountCode: "1200", creditMinor: valueMinor }];
        await postJournalEntryInTransaction(tx, context, { idempotencyKey: "inventory-movement:" + movement.id, description: input.movementType === "opening" || isOpeningBalanceAdjustment ? "Opening inventory valuation" : input.movementType === "damage" ? "Inventory damage / shrinkage" : "Inventory count adjustment", sourceType: "inventory_movement", sourceId: movement.id, lines });
      }
    }
    return { movement, balance: updatedBalance, replayed: false };
  }, { behavior: "immediate" })));
}

export async function listProducts(db: any, context: RetailBusinessContext, search = "", limit = 50, options: { includeInactive?: boolean; categoryId?: string | null } = {}) {
  assertPermission(context, "products.read");
  const term = search.trim().slice(0, 100), safeLimit = Math.max(1, Math.min(500, Math.trunc(limit) || 50));
  const rows = await db.select().from(products).where(and(
    eq(products.businessId, context.businessId),
    options.includeInactive ? undefined : eq(products.isActive, true),
    options.categoryId ? eq(products.categoryId, options.categoryId) : undefined,
    term ? or(like(products.name, `%${term}%`), like(products.sku, `%${term}%`)) : undefined
  )).orderBy(asc(products.name)).limit(safeLimit);
  if (!rows.length) return [];
  const productIds = rows.map((product: { id: string }) => product.id);
  const barcodeRows = await db.select({ productId: productBarcodes.productId, barcode: productBarcodes.barcode })
    .from(productBarcodes).where(and(eq(productBarcodes.businessId, context.businessId), inArray(productBarcodes.productId, productIds)))
    .orderBy(asc(productBarcodes.barcode));
  const barcodesByProduct = new Map<string, string[]>();
  for (const row of barcodeRows) {
    const barcodes = barcodesByProduct.get(row.productId) ?? [];
    barcodes.push(row.barcode);
    barcodesByProduct.set(row.productId, barcodes);
  }
  return rows.map((product: { id: string }) => {
    const barcodes = barcodesByProduct.get(product.id) ?? [];
    return { ...product, barcode: barcodes[0] ?? null, barcodes };
  });
}

export async function updateProduct(db: any, context: RetailBusinessContext, productId: string, input: ProductInput & { isActive?: boolean }) {
  assertPermission(context, "products.write");
  const { sku, name, baseUnit, costPriceMinor, taxRateBps, barcodes, brand, hsnCode, mrpMinor } = validateProductInput(input);
  return db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(products).where(and(eq(products.id, productId), eq(products.businessId, context.businessId))).limit(1);
    if (!existing) throw new CatalogueValidationError("Product not found in this business.");
    await assertCatalogueReferences(tx, context.businessId, input.categoryId, sku, barcodes, productId);
    if (input.barcodes !== undefined || input.barcode !== undefined) {
      await tx.delete(productBarcodes).where(and(eq(productBarcodes.businessId, context.businessId), eq(productBarcodes.productId, productId)));
      if (barcodes.length) await tx.insert(productBarcodes).values(barcodes.map(barcode => ({ id: randomUUID(), businessId: context.businessId, productId, barcode })));
    }
    const [updated] = await tx.update(products).set({ sku, name, baseUnit, sellingPriceMinor: input.sellingPriceMinor, costPriceMinor, taxRateBps, categoryId: input.categoryId ?? null, description: input.description?.trim() || null, brand, hsnCode, mrpMinor, isActive: input.isActive ?? existing.isActive, updatedAt: new Date() }).where(and(eq(products.id, productId), eq(products.businessId, context.businessId))).returning();
    await tx.insert(auditEvents).values({ id: randomUUID(), businessId: context.businessId, actorUserId: context.userId, action: input.isActive === false && existing.isActive ? "product.deactivated" : input.isActive === true && !existing.isActive ? "product.activated" : "product.updated", entityType: "product", entityId: productId, metadata: { sku, name, sellingPriceMinor: input.sellingPriceMinor, isActive: updated.isActive, barcodeCount: barcodes.length } });
    return { ...updated, barcode: barcodes[0] ?? null, barcodes };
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
      eq(productCategories.businessId, context.businessId), eq(productCategories.isActive, true)
    )).limit(1);
    if (!parent) throw new CatalogueValidationError("Parent category does not exist in this business.");
  }
  return db.transaction(async (tx: any) => {
    const [duplicate] = await tx.select({ id: productCategories.id }).from(productCategories).where(and(eq(productCategories.businessId, context.businessId), sql`lower(${productCategories.name}) = ${name.toLowerCase()}`)).limit(1);
    if (duplicate) throw new InventoryConflictError("A category with this name already exists in this business.");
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

export async function listProductCategories(db: any, context: RetailBusinessContext, includeInactive = false) {
  assertPermission(context, "products.read");
  return db.select().from(productCategories).where(and(eq(productCategories.businessId, context.businessId), includeInactive ? undefined : eq(productCategories.isActive, true))).orderBy(asc(productCategories.name));
}

export async function updateProductCategory(db: any, context: RetailBusinessContext, categoryId: string, input: { name?: string; parentCategoryId?: string | null; isActive?: boolean }) {
  assertPermission(context, "products.write");
  const name = input.name?.trim();
  if (input.name !== undefined && (!name || name.length > 100)) throw new CatalogueValidationError("Category name must be between 1 and 100 characters.");
  if (input.name === undefined && input.parentCategoryId === undefined && input.isActive === undefined) throw new CatalogueValidationError("Provide a category field to update.");
  return db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(productCategories).where(and(eq(productCategories.id, categoryId), eq(productCategories.businessId, context.businessId))).limit(1);
    if (!existing) throw new CatalogueValidationError("Category not found in this business.");
    const parentId = input.parentCategoryId === undefined ? existing.parentCategoryId : input.parentCategoryId;
    if (parentId) {
      if (parentId === categoryId) throw new CatalogueValidationError("A category cannot be its own parent.");
      const all = await tx.select({ id: productCategories.id, parentCategoryId: productCategories.parentCategoryId, isActive: productCategories.isActive }).from(productCategories).where(eq(productCategories.businessId, context.businessId));
      let cursor: string | null = parentId; const visited = new Set<string>();
      while (cursor) {
        if (cursor === categoryId) throw new CatalogueValidationError("Moving this category would create a category cycle.");
        if (visited.has(cursor)) throw new CatalogueValidationError("The category hierarchy already contains a cycle.");
        visited.add(cursor); cursor = all.find((row: { id: string; parentCategoryId: string | null; isActive: boolean }) => row.id === cursor)?.parentCategoryId ?? null;
      }
      const parent = all.find((row: { id: string; isActive: boolean }) => row.id === parentId);
      if (!parent) throw new CatalogueValidationError("Parent category not found in this business.");
      if (input.isActive === true && !parent.isActive) throw new CatalogueValidationError("Activate the parent category before activating this subcategory.");
    }
    if (input.isActive === false && existing.isActive) {
      const [assigned] = await tx.select({ id: products.id }).from(products).where(and(eq(products.businessId, context.businessId), eq(products.categoryId, categoryId), eq(products.isActive, true))).limit(1);
      if (assigned) throw new InventoryConflictError("Move active products to another category before deactivating this category.");
      const [child] = await tx.select({ id: productCategories.id }).from(productCategories).where(and(eq(productCategories.businessId, context.businessId), eq(productCategories.parentCategoryId, categoryId), eq(productCategories.isActive, true))).limit(1);
      if (child) throw new InventoryConflictError("Move active subcategories before deactivating this category.");
    }
    if (name !== undefined) {
      const [duplicate] = await tx.select({ id: productCategories.id }).from(productCategories).where(and(eq(productCategories.businessId, context.businessId), sql`lower(${productCategories.name}) = ${name.toLowerCase()}`)).limit(1);
      if (duplicate && duplicate.id !== categoryId) throw new InventoryConflictError("A category with this name already exists in this business.");
    }
    const [updated] = await tx.update(productCategories).set({ ...(name === undefined ? {} : { name }), ...(input.parentCategoryId === undefined ? {} : { parentCategoryId: input.parentCategoryId }), ...(input.isActive === undefined ? {} : { isActive: input.isActive }), updatedAt: new Date() }).where(and(eq(productCategories.id, categoryId), eq(productCategories.businessId, context.businessId))).returning();
    await tx.insert(auditEvents).values({ id: randomUUID(), businessId: context.businessId, actorUserId: context.userId, action: input.isActive === false ? "product_category.deactivated" : input.isActive === true ? "product_category.activated" : "product_category.updated", entityType: "product_category", entityId: categoryId, metadata: { changedFields: Object.keys(input) } });
    return updated;
  });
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
