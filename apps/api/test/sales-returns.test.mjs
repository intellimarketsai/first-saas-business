import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { createProduct, recordInventoryMovement } from "../dist/modules/inventory/inventory.service.js";
import { createSale } from "../dist/modules/sales/sales.service.js";
import {
  createSaleReturn, SaleReturnConflictError
} from "../dist/modules/sales/sales-return.service.js";
import { getCurrentStoreDay, openStoreDay } from "../dist/modules/operations/store-day.service.js";
import {
  inventoryBalances, inventoryMovements, saleRefunds, saleReturnItems, saleReturns
} from "../dist/db/schema.js";

test("partial sale returns cap returned quantity and refund only the original line value", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  try {
    const userId = randomUUID();
    await syncSupabaseIdentity(db, {
      id: userId, email: `returns-${suffix}@example.test`,
      displayName: "Returns Manager", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: userId, businessName: "Returns Test Mart",
      storeName: "Main Store", storeCode: `R-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    await openStoreDay(db, context, {
      openingCashMinor: 0, idempotencyKey: `open-${suffix}`
    });
    const product = await createProduct(db, context, {
      sku: `ITEM-${suffix.slice(0, 8)}`, name: "Packaged Item", baseUnit: "each",
      sellingPriceMinor: 6500, costPriceMinor: 5100, taxRateBps: 500
    });
    await recordInventoryMovement(db, context, {
      productId: product.id, movementType: "opening", quantityDeltaMicros: 5_000_000,
      unitCostMinor: 5100, idempotencyKey: `opening-${suffix}`
    });
    const sale = await createSale(db, context, {
      idempotencyKey: `sale-${suffix}`,
      items: [{ productId: product.id, quantityMicros: 2_000_000, discountMinor: 1000 }],
      payments: [{ method: "cash", amountMinor: 12600 }]
    });
    const saleItemId = sale.items[0].id;

    const firstReturnInput = {
      idempotencyKey: `return-one-${suffix}`,
      reason: "Customer changed mind",
      items: [{ saleItemId, quantityMicros: 1_000_000, restock: true }],
      refunds: [{ method: "cash", amountMinor: 6300 }]
    };
    const firstReturn = await createSaleReturn(db, context, sale.sale.id, firstReturnInput);
    assert.equal(firstReturn.return.refundTotalMinor, 6300);
    assert.equal(firstReturn.items[0].restock, true);
    const replay = await createSaleReturn(db, context, sale.sale.id, firstReturnInput);
    assert.equal(replay.replayed, true);
    assert.equal(replay.return.id, firstReturn.return.id);

    await assert.rejects(createSaleReturn(db, context, sale.sale.id, {
      idempotencyKey: `over-return-${suffix}`,
      items: [{ saleItemId, quantityMicros: 2_000_000, restock: true }],
      refunds: [{ method: "cash", amountMinor: 12600 }]
    }), SaleReturnConflictError);

    const finalReturn = await createSaleReturn(db, context, sale.sale.id, {
      idempotencyKey: `return-two-${suffix}`,
      items: [{ saleItemId, quantityMicros: 1_000_000, restock: false }],
      refunds: [{ method: "upi", amountMinor: 6300, reference: "REFUND-TEST-001" }]
    });
    assert.equal(finalReturn.return.refundTotalMinor, 6300);
    assert.equal(finalReturn.items[0].restock, false);

    const [balance] = await db.select().from(inventoryBalances).where(sql`product_id = ${product.id}`);
    assert.equal(balance.quantityMicros, 4_000_000);
    assert.equal((await db.select().from(saleReturns)).length, 2);
    assert.equal((await db.select().from(saleReturnItems)).length, 2);
    assert.equal((await db.select().from(saleRefunds)).length, 2);
    assert.equal((await db.select().from(inventoryMovements)).length, 3);
    assert.equal((await getCurrentStoreDay(db, context)).expectedCashMinor, 6300);
    await assert.rejects(db.run(sql`UPDATE sale_returns SET refund_total_minor = 1 WHERE id = ${firstReturn.return.id}`));
  } finally {
    await close();
  }
});
