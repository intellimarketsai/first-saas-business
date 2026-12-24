import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {sql} from "drizzle-orm";
import {createTestDatabase} from "./helpers/database.mjs";
import {createBusinessWorkspace,resolveBusinessContext,syncSupabaseIdentity} from "../dist/modules/business/business.service.js";
import {createProduct} from "../dist/modules/inventory/inventory.service.js";
import {createSupplier,receiveGoods} from "../dist/modules/purchasing/purchasing.service.js";
import {approvePurchaseOrder,createPurchaseOrder,listPurchaseOrders,PurchaseOrderConflictError} from "../dist/modules/purchasing/purchase-orders.service.js";
import {inventoryBalances} from "../dist/db/schema.js";
test("purchase orders approve, accept partial receipts and close only when fully received",async()=>{
 const {db,close}=await createTestDatabase();const suffix=randomUUID();
 try{
  const userId=randomUUID();await syncSupabaseIdentity(db,{id:userId,email:`po-${suffix}@example.test`,displayName:"Buyer",emailVerifiedAt:new Date()});
  const workspace=await createBusinessWorkspace(db,{ownerUserId:userId,businessName:"PO Test Mart",storeName:"Main",storeCode:`PO-${suffix.slice(0,6)}`});
  const context=await resolveBusinessContext(db,{userId,businessId:workspace.business.id,storeId:workspace.store.id});
  const supplier=await createSupplier(db,context,{name:"PO Supplier"});const product=await createProduct(db,context,{sku:`PO-${suffix.slice(0,8)}`,name:"Rice 1 kg",baseUnit:"each",sellingPriceMinor:7000,costPriceMinor:5000});
  const input={supplierId:supplier.id,idempotencyKey:`po-key-${suffix}`,expectedDeliveryDate:"2027-01-10",items:[{productId:product.id,quantityMicros:10_000_000,unitCostMinor:5000}]};
  const created=await createPurchaseOrder(db,context,input);assert.equal(created.order.status,"draft");assert.equal(created.order.totalCostMinor,50000);assert.equal((await createPurchaseOrder(db,context,input)).replayed,true);
  assert.equal((await approvePurchaseOrder(db,context,created.order.id)).status,"approved");await assert.rejects(approvePurchaseOrder(db,context,created.order.id),PurchaseOrderConflictError);
  await receiveGoods(db,context,{supplierId:supplier.id,purchaseOrderId:created.order.id,idempotencyKey:`po-gr1-${suffix}`,items:[{productId:product.id,quantityMicros:4_000_000,unitCostMinor:5000}]});
  let order=(await listPurchaseOrders(db,context))[0];assert.equal(order.status,"partially_received");assert.equal(order.items[0].receivedQuantityMicros,4_000_000);
  await assert.rejects(receiveGoods(db,context,{supplierId:supplier.id,purchaseOrderId:created.order.id,idempotencyKey:`po-over-${suffix}`,items:[{productId:product.id,quantityMicros:7_000_000,unitCostMinor:5000}]}),/outstanding quantity/);
  await receiveGoods(db,context,{supplierId:supplier.id,purchaseOrderId:created.order.id,idempotencyKey:`po-gr2-${suffix}`,items:[{productId:product.id,quantityMicros:6_000_000,unitCostMinor:5000}]});
  order=(await listPurchaseOrders(db,context))[0];assert.equal(order.status,"received");assert.equal(order.items[0].receivedQuantityMicros,10_000_000);
  const [balance]=await db.select().from(inventoryBalances).where(sql`product_id=${product.id}`);assert.equal(balance.quantityMicros,10_000_000);
 }finally{await close();}
});
