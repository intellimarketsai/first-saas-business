import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createProduct, createProductCategory, importProducts, InventoryConflictError, listProductCategories, listProducts, updateProduct, updateProductCategory } from "../dist/modules/inventory/inventory.service.js";

test("catalogue supports multiple barcodes, category lifecycle, inactive products and bulk import", async () => {
  const { db, close } = await createTestDatabase(); const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, { id: userId, email: `catalogue-${suffix}@example.test`, displayName: "Catalogue Owner", emailVerifiedAt: new Date() });
    const workspace = await createBusinessWorkspace(db, { ownerUserId: userId, businessName: "Catalogue Test", storeName: "Main", storeCode: `CAT-${suffix.slice(0,6)}` });
    const context = await resolveBusinessContext(db, { userId, businessId: workspace.business.id, storeId: workspace.store.id });
    const parent = await createProductCategory(db, context, { name: "Grocery" });
    const child = await createProductCategory(db, context, { name: "Rice", parentCategoryId: parent.id });
    await assert.rejects(updateProductCategory(db, context, parent.id, { parentCategoryId: child.id }), /cycle/);
    const product = await createProduct(db, context, { sku: `RICE-${suffix.slice(0,8)}`, name: "Basmati Rice 1 kg", baseUnit: "each", sellingPriceMinor: 8500, costPriceMinor: 7000, taxRateBps: 500, categoryId: child.id, brand: "India Gate", hsnCode: "10063020", mrpMinor: 9000, barcodes: [`890${suffix.slice(0,10)}`, `891${suffix.slice(0,10)}`] });
    assert.equal(product.barcodes.length, 2);
    assert.equal(product.brand, "India Gate"); assert.equal(product.hsnCode, "10063020"); assert.equal(product.mrpMinor, 9000);
    await assert.rejects(createProduct(db, context, { sku: `MRP-${suffix.slice(0,8)}`, name: "Invalid MRP", baseUnit: "each", sellingPriceMinor: 5000, mrpMinor: 4000 }));
    assert.equal((await listProducts(db, context))[0].barcodes.length, 2);
    await assert.rejects(createProduct(db, context, { sku: `OTHER-${suffix.slice(0,8)}`, name: "Barcode Collision", baseUnit: "each", sellingPriceMinor: 10, barcodes: [product.barcodes[1]] }), InventoryConflictError);
    await assert.rejects(createProductCategory(db, context, { name: "grocery" }), InventoryConflictError);
    const renamed = await updateProductCategory(db, context, child.id, { name: "Premium Rice" });
    assert.equal(renamed.name, "Premium Rice");
    await assert.rejects(updateProductCategory(db, context, child.id, { isActive: false }), InventoryConflictError);
    await updateProduct(db, context, product.id, { sku: product.sku, name: product.name, baseUnit: product.baseUnit, sellingPriceMinor: product.sellingPriceMinor, costPriceMinor: product.costPriceMinor, taxRateBps: product.taxRateBps, categoryId: null, barcodes: product.barcodes, isActive: false });
    assert.equal((await listProducts(db, context)).length, 0);
    assert.equal((await listProducts(db, context, "", 50, { includeInactive: true })).length, 1);
    await updateProductCategory(db, context, child.id, { isActive: false });
    assert.equal((await listProductCategories(db, context)).length, 1);
    assert.equal((await listProductCategories(db, context, true)).length, 2);
    const imported = await importProducts(db, context, [
      { sku: `NEW-${suffix.slice(0,8)}`, name: "Imported Lentils", baseUnit: "kg", sellingPriceMinor: 12000 },
      { sku: `NEW-${suffix.slice(0,8)}`, name: "Duplicate SKU", baseUnit: "kg", sellingPriceMinor: 12000 },
      { sku: "BAD-UNIT", name: "Invalid Unit", baseUnit: "bundle", sellingPriceMinor: 100 }
    ]);
    assert.equal(imported.total, 3); assert.equal(imported.imported, 1); assert.equal(imported.failed, 2);
  } finally { await close(); }
});
