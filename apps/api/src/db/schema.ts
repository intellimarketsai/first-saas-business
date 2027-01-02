import {
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`);
const updatedAt = () =>
  integer("updated_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`);

export const membershipStatus = ["invited", "active", "suspended", "removed"] as const;
export const storeAccessMode = ["all_stores", "selected_stores"] as const;

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  displayName: text("display_name").notNull(),
  emailVerifiedAt: integer("email_verified_at", { mode: "timestamp_ms" }),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex("users_email_lower_unique").on(sql`lower(${table.email})`)]);

export const businesses = sqliteTable("businesses", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  businessType: text("business_type"),
  legalName: text("legal_name"),
  phone: text("phone"),
  email: text("email"),
  gstin: text("gstin"),
  referralCode: text("referral_code"),
  currencyCode: text("currency_code").notNull().default("INR"),
  timeZone: text("time_zone").notNull().default("Asia/Kolkata"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex("businesses_slug_unique").on(table.slug), index("businesses_referral_code_idx").on(table.referralCode)]);

export const stores = sqliteTable("stores", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  name: text("name").notNull(),
  addressLine1: text("address_line_1"),
  addressLine2: text("address_line_2"),
  city: text("city"),
  state: text("state"),
  postalCode: text("postal_code"),
  countryCode: text("country_code").notNull().default("IN"),
  timeZone: text("time_zone").notNull().default("Asia/Kolkata"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("stores_business_code_unique").on(table.businessId, table.code),
  uniqueIndex("stores_business_id_unique").on(table.businessId, table.id),
  index("stores_business_active_idx").on(table.businessId, table.isActive)
]);

export const roles = sqliteTable("roles", {
  id: text("id").primaryKey(),
  key: text("key").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  isSystem: integer("is_system", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex("roles_key_unique").on(table.key)]);

export const permissions = sqliteTable("permissions", {
  id: text("id").primaryKey(),
  key: text("key").notNull(),
  description: text("description"),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex("permissions_key_unique").on(table.key)]);

export const rolePermissions = sqliteTable("role_permissions", {
  roleId: text("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
  permissionId: text("permission_id").notNull().references(() => permissions.id, { onDelete: "cascade" })
}, (table) => [
  primaryKey({ columns: [table.roleId, table.permissionId] }),
  index("role_permissions_permission_idx").on(table.permissionId)
]);

export const memberships = sqliteTable("memberships", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  roleId: text("role_id").notNull().references(() => roles.id, { onDelete: "restrict" }),
  status: text("status", { enum: membershipStatus }).notNull().default("invited"),
  storeAccessMode: text("store_access_mode", { enum: storeAccessMode }).notNull().default("selected_stores"),
  invitedByUserId: text("invited_by_user_id").references(() => users.id, { onDelete: "set null" }),
  joinedAt: integer("joined_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("memberships_business_user_unique").on(table.businessId, table.userId),
  uniqueIndex("memberships_business_id_unique").on(table.businessId, table.id),
  index("memberships_user_status_idx").on(table.userId, table.status),
  index("memberships_business_status_idx").on(table.businessId, table.status)
]);

export const membershipStoreAccess = sqliteTable("membership_store_access", {
  businessId: text("business_id").notNull(),
  membershipId: text("membership_id").notNull(),
  storeId: text("store_id").notNull(),
  createdAt: createdAt()
}, (table) => [
  primaryKey({ columns: [table.membershipId, table.storeId] }),
  foreignKey({
    name: "membership_store_access_membership_fk",
    columns: [table.businessId, table.membershipId],
    foreignColumns: [memberships.businessId, memberships.id]
  }).onDelete("cascade"),
  foreignKey({
    name: "membership_store_access_store_fk",
    columns: [table.businessId, table.storeId],
    foreignColumns: [stores.businessId, stores.id]
  }).onDelete("cascade"),
  index("membership_store_access_business_idx").on(table.businessId)
]);

export const staffProfiles = sqliteTable("staff_profiles", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  membershipId: text("membership_id").notNull(),
  employeeCode: text("employee_code"),
  phone: text("phone"),
  jobTitle: text("job_title"),
  employmentType: text("employment_type", { enum: ["full_time", "part_time", "contract", "temporary"] }),
  startDate: text("start_date"),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("staff_profiles_membership_unique").on(table.businessId, table.membershipId),
  uniqueIndex("staff_profiles_employee_code_unique").on(table.businessId, sql`lower(${table.employeeCode})`).where(sql`${table.employeeCode} IS NOT NULL`),
  foreignKey({
    name: "staff_profiles_membership_fk",
    columns: [table.businessId, table.membershipId],
    foreignColumns: [memberships.businessId, memberships.id]
  }).onDelete("cascade")
]);

export const auditEvents = sqliteTable("audit_events", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "restrict" }),
  actorUserId: text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  metadata: text("metadata", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
  requestId: text("request_id"),
  createdAt: createdAt()
}, (table) => [
  index("audit_events_business_created_idx").on(table.businessId, table.createdAt),
  index("audit_events_actor_created_idx").on(table.actorUserId, table.createdAt)
]);


export const productCategories = sqliteTable("product_categories", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  parentCategoryId: text("parent_category_id"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("product_categories_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("product_categories_business_name_unique").on(table.businessId, sql`lower(${table.name})`),
]);

export const products = sqliteTable("products", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  categoryId: text("category_id"),
  sku: text("sku").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  brand: text("brand"),
  hsnCode: text("hsn_code"),
  mrpMinor: integer("mrp_minor"),
  baseUnit: text("base_unit").notNull(),
  quantityScale: integer("quantity_scale").notNull().default(1000000),
  sellingPriceMinor: integer("selling_price_minor").notNull(),
  costPriceMinor: integer("cost_price_minor").notNull().default(0),
  taxRateBps: integer("tax_rate_bps").notNull().default(0),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("products_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("products_business_sku_unique").on(table.businessId, sql`lower(${table.sku})`),
  foreignKey({
    name: "products_category_fk",
    columns: [table.businessId, table.categoryId],
    foreignColumns: [productCategories.businessId, productCategories.id]
  }).onDelete("restrict"),
  index("products_business_active_idx").on(table.businessId, table.isActive),
  index("products_business_name_idx").on(table.businessId, table.name)
]);

export const productBarcodes = sqliteTable("product_barcodes", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  productId: text("product_id").notNull(),
  barcode: text("barcode").notNull(),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("product_barcodes_business_barcode_unique").on(table.businessId, table.barcode),
  foreignKey({
    name: "product_barcodes_product_fk",
    columns: [table.businessId, table.productId],
    foreignColumns: [products.businessId, products.id]
  }).onDelete("cascade"),
  index("product_barcodes_product_idx").on(table.businessId, table.productId)
]);

export const inventoryMovements = sqliteTable("inventory_movements", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  productId: text("product_id").notNull(),
  movementType: text("movement_type", { enum: ["opening", "purchase_receipt", "sale", "customer_return", "supplier_return", "adjustment", "damage", "transfer_in", "transfer_out"] }).notNull(),
  quantityDeltaMicros: integer("quantity_delta_micros").notNull(),
  unitCostMinor: integer("unit_cost_minor").notNull().default(0),
  referenceType: text("reference_type"),
  referenceId: text("reference_id"),
  idempotencyKey: text("idempotency_key").notNull(),
  actorUserId: text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  note: text("note"),
  occurredAt: integer("occurred_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("inventory_movements_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("inventory_movements_idempotency_unique").on(table.businessId, table.idempotencyKey),
  foreignKey({
    name: "inventory_movements_store_fk",
    columns: [table.businessId, table.storeId],
    foreignColumns: [stores.businessId, stores.id]
  }).onDelete("restrict"),
  foreignKey({
    name: "inventory_movements_product_fk",
    columns: [table.businessId, table.productId],
    foreignColumns: [products.businessId, products.id]
  }).onDelete("restrict"),
  index("inventory_movements_store_product_created_idx").on(table.businessId, table.storeId, table.productId, table.createdAt)
]);

export const inventoryBalances = sqliteTable("inventory_balances", {
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  productId: text("product_id").notNull(),
  quantityMicros: integer("quantity_micros").notNull().default(0),
  updatedAt: updatedAt()
}, (table) => [
  primaryKey({ columns: [table.storeId, table.productId] }),
  foreignKey({
    name: "inventory_balances_store_fk",
    columns: [table.businessId, table.storeId],
    foreignColumns: [stores.businessId, stores.id]
  }).onDelete("cascade"),
  foreignKey({
    name: "inventory_balances_product_fk",
    columns: [table.businessId, table.productId],
    foreignColumns: [products.businessId, products.id]
  }).onDelete("cascade"),
  index("inventory_balances_business_product_idx").on(table.businessId, table.productId)
]);


export const storeCounters = sqliteTable("store_counters", {
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  counterKey: text("counter_key").notNull(),
  currentValue: integer("current_value").notNull().default(0),
  updatedAt: updatedAt()
}, (table) => [
  primaryKey({ columns: [table.storeId, table.counterKey] }),
  foreignKey({
    name: "store_counters_store_fk",
    columns: [table.businessId, table.storeId],
    foreignColumns: [stores.businessId, stores.id]
  }).onDelete("cascade")
]);

export const sales = sqliteTable("sales", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  receiptNumber: text("receipt_number").notNull(),
  customerId: text("customer_id"),
  cashierUserId: text("cashier_user_id").references(() => users.id, { onDelete: "set null" }),
  subtotalMinor: integer("subtotal_minor").notNull(),
  discountMinor: integer("discount_minor").notNull(),
  taxMinor: integer("tax_minor").notNull(),
  totalMinor: integer("total_minor").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  requestFingerprint: text("request_fingerprint").notNull(),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("sales_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("sales_business_store_id_unique").on(table.businessId, table.storeId, table.id),
  uniqueIndex("sales_receipt_number_unique").on(table.businessId, table.storeId, table.receiptNumber),
  uniqueIndex("sales_idempotency_unique").on(table.businessId, table.idempotencyKey),
  foreignKey({
    name: "sales_store_fk",
    columns: [table.businessId, table.storeId],
    foreignColumns: [stores.businessId, stores.id]
  }).onDelete("restrict"),
  index("sales_store_created_idx").on(table.businessId, table.storeId, table.createdAt),
  index("sales_customer_idx").on(table.businessId, table.customerId)
]);

export const saleItems = sqliteTable("sale_items", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  saleId: text("sale_id").notNull(),
  productId: text("product_id").notNull(),
  productSkuSnapshot: text("product_sku_snapshot").notNull(),
  productNameSnapshot: text("product_name_snapshot").notNull(),
  quantityMicros: integer("quantity_micros").notNull(),
  unitPriceMinor: integer("unit_price_minor").notNull(),
  discountMinor: integer("discount_minor").notNull(),
  taxRateBps: integer("tax_rate_bps").notNull(),
  taxMinor: integer("tax_minor").notNull(),
  lineTotalMinor: integer("line_total_minor").notNull(),
  unitCostMinor: integer("unit_cost_minor").notNull(),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("sale_items_business_store_id_unique").on(table.businessId, table.storeId, table.id),
  foreignKey({
    name: "sale_items_sale_fk",
    columns: [table.businessId, table.storeId, table.saleId],
    foreignColumns: [sales.businessId, sales.storeId, sales.id]
  }).onDelete("restrict"),
  foreignKey({
    name: "sale_items_product_fk",
    columns: [table.businessId, table.productId],
    foreignColumns: [products.businessId, products.id]
  }).onDelete("restrict"),
  index("sale_items_sale_idx").on(table.businessId, table.saleId),
  index("sale_items_product_idx").on(table.businessId, table.productId)
]);

export const salePayments = sqliteTable("sale_payments", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  saleId: text("sale_id").notNull(),
  method: text("method", { enum: ["cash", "upi", "card", "bank_transfer", "other"] }).notNull(),
  amountMinor: integer("amount_minor").notNull(),
  cashReceivedMinor: integer("cash_received_minor"),
  reference: text("reference"),
  createdAt: createdAt()
}, (table) => [
  foreignKey({
    name: "sale_payments_sale_fk",
    columns: [table.businessId, table.storeId, table.saleId],
    foreignColumns: [sales.businessId, sales.storeId, sales.id]
  }).onDelete("restrict"),
  index("sale_payments_sale_idx").on(table.businessId, table.saleId)
]);

export const suppliers = sqliteTable("suppliers", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  phone: text("phone"),
  email: text("email"),
  gstin: text("gstin"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("suppliers_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("suppliers_business_name_unique").on(table.businessId, sql`lower(${table.name})`),
  index("suppliers_business_active_idx").on(table.businessId, table.isActive)
]);

export const goodsReceipts = sqliteTable("goods_receipts", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  supplierId: text("supplier_id").notNull(),
  purchaseOrderId: text("purchase_order_id"),
  receiptNumber: text("receipt_number").notNull(),
  receivedByUserId: text("received_by_user_id").references(() => users.id, { onDelete: "set null" }),
  totalCostMinor: integer("total_cost_minor").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  requestFingerprint: text("request_fingerprint").notNull(),
  receivedAt: integer("received_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("goods_receipts_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("goods_receipts_business_store_id_unique").on(table.businessId, table.storeId, table.id),
  uniqueIndex("goods_receipts_number_unique").on(table.businessId, table.storeId, table.receiptNumber),
  uniqueIndex("goods_receipts_idempotency_unique").on(table.businessId, table.idempotencyKey),
  foreignKey({
    name: "goods_receipts_store_fk",
    columns: [table.businessId, table.storeId],
    foreignColumns: [stores.businessId, stores.id]
  }).onDelete("restrict"),
  foreignKey({
    name: "goods_receipts_supplier_fk",
    columns: [table.businessId, table.supplierId],
    foreignColumns: [suppliers.businessId, suppliers.id]
  }).onDelete("restrict"),
  index("goods_receipts_store_received_idx").on(table.businessId, table.storeId, table.receivedAt)
]);

export const goodsReceiptItems = sqliteTable("goods_receipt_items", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  goodsReceiptId: text("goods_receipt_id").notNull(),
  productId: text("product_id").notNull(),
  productSkuSnapshot: text("product_sku_snapshot").notNull(),
  productNameSnapshot: text("product_name_snapshot").notNull(),
  quantityMicros: integer("quantity_micros").notNull(),
  unitCostMinor: integer("unit_cost_minor").notNull(),
  lineCostMinor: integer("line_cost_minor").notNull(),
  createdAt: createdAt()
}, (table) => [
  foreignKey({
    name: "goods_receipt_items_receipt_fk",
    columns: [table.businessId, table.storeId, table.goodsReceiptId],
    foreignColumns: [goodsReceipts.businessId, goodsReceipts.storeId, goodsReceipts.id]
  }).onDelete("restrict"),
  foreignKey({
    name: "goods_receipt_items_product_fk",
    columns: [table.businessId, table.productId],
    foreignColumns: [products.businessId, products.id]
  }).onDelete("restrict"),
  index("goods_receipt_items_receipt_idx").on(table.businessId, table.goodsReceiptId),
  index("goods_receipt_items_product_idx").on(table.businessId, table.productId)
]);


export const saleReturns = sqliteTable("sale_returns", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  saleId: text("sale_id").notNull(),
  returnType: text("return_type").notNull().default("return"),
  returnNumber: text("return_number").notNull(),
  processedByUserId: text("processed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  reason: text("reason"),
  refundTotalMinor: integer("refund_total_minor").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  requestFingerprint: text("request_fingerprint").notNull(),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("sale_returns_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("sale_returns_business_store_id_unique").on(table.businessId, table.storeId, table.id),
  uniqueIndex("sale_returns_number_unique").on(table.businessId, table.storeId, table.returnNumber),
  uniqueIndex("sale_returns_idempotency_unique").on(table.businessId, table.idempotencyKey),
  foreignKey({
    name: "sale_returns_sale_fk",
    columns: [table.businessId, table.storeId, table.saleId],
    foreignColumns: [sales.businessId, sales.storeId, sales.id]
  }).onDelete("restrict"),
  index("sale_returns_sale_created_idx").on(table.businessId, table.storeId, table.saleId, table.createdAt),
  uniqueIndex("sale_returns_one_void_per_sale").on(table.businessId, table.storeId, table.saleId).where(sql`${table.returnType} = 'void'`)
]);

export const saleReturnItems = sqliteTable("sale_return_items", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  returnId: text("return_id").notNull(),
  saleItemId: text("sale_item_id").notNull(),
  productId: text("product_id").notNull(),
  quantityMicros: integer("quantity_micros").notNull(),
  refundMinor: integer("refund_minor").notNull(),
  taxMinor: integer("tax_minor").notNull().default(0),
  restock: integer("restock", { mode: "boolean" }).notNull(),
  createdAt: createdAt()
}, (table) => [
  foreignKey({
    name: "sale_return_items_return_fk",
    columns: [table.businessId, table.storeId, table.returnId],
    foreignColumns: [saleReturns.businessId, saleReturns.storeId, saleReturns.id]
  }).onDelete("restrict"),
  foreignKey({
    name: "sale_return_items_sale_item_fk",
    columns: [table.businessId, table.storeId, table.saleItemId],
    foreignColumns: [saleItems.businessId, saleItems.storeId, saleItems.id]
  }).onDelete("restrict"),
  foreignKey({
    name: "sale_return_items_product_fk",
    columns: [table.businessId, table.productId],
    foreignColumns: [products.businessId, products.id]
  }).onDelete("restrict"),
  index("sale_return_items_sale_item_idx").on(table.businessId, table.storeId, table.saleItemId)
]);

export const saleRefunds = sqliteTable("sale_refunds", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  returnId: text("return_id").notNull(),
  method: text("method", { enum: ["cash", "upi", "card", "bank_transfer", "other"] }).notNull(),
  amountMinor: integer("amount_minor").notNull(),
  reference: text("reference"),
  createdAt: createdAt()
}, (table) => [
  foreignKey({
    name: "sale_refunds_return_fk",
    columns: [table.businessId, table.storeId, table.returnId],
    foreignColumns: [saleReturns.businessId, saleReturns.storeId, saleReturns.id]
  }).onDelete("restrict"),
  index("sale_refunds_return_idx").on(table.businessId, table.storeId, table.returnId)
]);

export const storeDaySessions = sqliteTable("store_day_sessions", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  businessDate: text("business_date").notNull(),
  status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
  openedByUserId: text("opened_by_user_id").references(() => users.id, { onDelete: "set null" }),
  openedAt: integer("opened_at", { mode: "timestamp_ms" }).notNull(),
  openingCashMinor: integer("opening_cash_minor").notNull(),
  openIdempotencyKey: text("open_idempotency_key").notNull(),
  closedByUserId: text("closed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  closedAt: integer("closed_at", { mode: "timestamp_ms" }),
  closingCashCountedMinor: integer("closing_cash_counted_minor"),
  expectedCashMinor: integer("expected_cash_minor"),
  varianceMinor: integer("variance_minor"),
  closeIdempotencyKey: text("close_idempotency_key"),
  note: text("note"),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("store_day_sessions_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("store_day_sessions_business_store_id_unique").on(table.businessId, table.storeId, table.id),
  uniqueIndex("store_day_sessions_store_date_unique").on(table.businessId, table.storeId, table.businessDate),
  uniqueIndex("store_day_sessions_open_idempotency_unique").on(table.businessId, table.openIdempotencyKey),
  uniqueIndex("store_day_sessions_close_idempotency_unique").on(table.businessId, table.closeIdempotencyKey),
  foreignKey({
    name: "store_day_sessions_store_fk",
    columns: [table.businessId, table.storeId],
    foreignColumns: [stores.businessId, stores.id]
  }).onDelete("restrict"),
  index("store_day_sessions_store_status_idx").on(table.businessId, table.storeId, table.status)
]);

export const cashDrawerEvents = sqliteTable("cash_drawer_events", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  sessionId: text("session_id").notNull(),
  eventType: text("event_type", { enum: ["opening_float", "cash_sale", "cash_refund", "cash_in", "cash_out", "cash_drop", "cash_payout"] }).notNull(),
  amountDeltaMinor: integer("amount_delta_minor").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  referenceType: text("reference_type"),
  referenceId: text("reference_id"),
  actorUserId: text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  note: text("note"),
  occurredAt: integer("occurred_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("cash_drawer_events_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("cash_drawer_events_idempotency_unique").on(table.businessId, table.idempotencyKey),
  foreignKey({
    name: "cash_drawer_events_session_fk",
    columns: [table.businessId, table.storeId, table.sessionId],
    foreignColumns: [storeDaySessions.businessId, storeDaySessions.storeId, storeDaySessions.id]
  }).onDelete("restrict"),
  index("cash_drawer_events_session_created_idx").on(table.businessId, table.storeId, table.sessionId, table.createdAt)
]);


export const storeOperatingSchedules = sqliteTable("store_operating_schedules", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  dayOfWeek: integer("day_of_week").notNull(),
  isClosed: integer("is_closed", { mode: "boolean" }).notNull().default(false),
  opensAt: text("opens_at"),
  closesAt: text("closes_at"),
  updatedByUserId: text("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("store_operating_schedules_business_store_day_unique").on(table.businessId, table.storeId, table.dayOfWeek),
  foreignKey({
    name: "store_operating_schedules_store_fk",
    columns: [table.businessId, table.storeId],
    foreignColumns: [stores.businessId, stores.id]
  }).onDelete("cascade")
]);


export const expenses = sqliteTable("expenses", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  expenseNumber: text("expense_number").notNull(),
  category: text("category").notNull(),
  description: text("description").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  paymentMethod: text("payment_method", { enum: ["cash", "upi", "card", "bank_transfer", "other"] }).notNull(),
  reference: text("reference"),
  recordedByUserId: text("recorded_by_user_id").references(() => users.id, { onDelete: "set null" }),
  idempotencyKey: text("idempotency_key").notNull(),
  requestFingerprint: text("request_fingerprint").notNull(),
  incurredAt: integer("incurred_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("expenses_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("expenses_business_store_id_unique").on(table.businessId, table.storeId, table.id),
  uniqueIndex("expenses_number_unique").on(table.businessId, table.storeId, table.expenseNumber),
  uniqueIndex("expenses_idempotency_unique").on(table.businessId, table.idempotencyKey),
  foreignKey({
    name: "expenses_store_fk",
    columns: [table.businessId, table.storeId],
    foreignColumns: [stores.businessId, stores.id]
  }).onDelete("restrict"),
  index("expenses_store_created_idx").on(table.businessId, table.storeId, table.createdAt)
]);


export const customers = sqliteTable("customers", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  name: text("name").notNull(),
  phone: text("phone"),
  email: text("email"),
  notes: text("notes"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  idempotencyKey: text("idempotency_key").notNull(),
  requestFingerprint: text("request_fingerprint").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("customers_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("customers_idempotency_unique").on(table.businessId, table.idempotencyKey),
  foreignKey({
    name: "customers_business_fk",
    columns: [table.businessId],
    foreignColumns: [businesses.id]
  }).onDelete("restrict"),
  index("customers_business_phone_idx").on(table.businessId, table.phone),
  index("customers_business_name_idx").on(table.businessId, table.name)
]);


export const supplierInvoices = sqliteTable("supplier_invoices", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  supplierId: text("supplier_id").notNull(),
  goodsReceiptId: text("goods_receipt_id"),
  invoiceNumber: text("invoice_number").notNull(),
  totalMinor: integer("total_minor").notNull(),
  dueDate: text("due_date"),
  recordedByUserId: text("recorded_by_user_id").references(() => users.id, { onDelete: "set null" }),
  idempotencyKey: text("idempotency_key").notNull(),
  requestFingerprint: text("request_fingerprint").notNull(),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("supplier_invoices_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("supplier_invoices_business_store_id_unique").on(table.businessId, table.storeId, table.id),
  uniqueIndex("supplier_invoices_supplier_number_unique").on(table.businessId, table.storeId, table.supplierId, table.invoiceNumber),
  uniqueIndex("supplier_invoices_idempotency_unique").on(table.businessId, table.idempotencyKey),
  uniqueIndex("supplier_invoices_receipt_unique").on(table.businessId, table.storeId, table.goodsReceiptId),
  foreignKey({
    name: "supplier_invoices_store_fk",
    columns: [table.businessId, table.storeId],
    foreignColumns: [stores.businessId, stores.id]
  }).onDelete("restrict"),
  foreignKey({
    name: "supplier_invoices_supplier_fk",
    columns: [table.businessId, table.supplierId],
    foreignColumns: [suppliers.businessId, suppliers.id]
  }).onDelete("restrict"),
  foreignKey({
    name: "supplier_invoices_receipt_fk",
    columns: [table.businessId, table.storeId, table.goodsReceiptId],
    foreignColumns: [goodsReceipts.businessId, goodsReceipts.storeId, goodsReceipts.id]
  }).onDelete("restrict"),
  index("supplier_invoices_due_idx").on(table.businessId, table.storeId, table.dueDate)
]);

export const supplierInvoicePayments = sqliteTable("supplier_invoice_payments", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  supplierInvoiceId: text("supplier_invoice_id").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  paymentMethod: text("payment_method", { enum: ["cash", "upi", "card", "bank_transfer", "other"] }).notNull(),
  reference: text("reference"),
  recordedByUserId: text("recorded_by_user_id").references(() => users.id, { onDelete: "set null" }),
  idempotencyKey: text("idempotency_key").notNull(),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("supplier_invoice_payments_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("supplier_invoice_payments_idempotency_unique").on(table.businessId, table.idempotencyKey),
  foreignKey({
    name: "supplier_invoice_payments_invoice_fk",
    columns: [table.businessId, table.storeId, table.supplierInvoiceId],
    foreignColumns: [supplierInvoices.businessId, supplierInvoices.storeId, supplierInvoices.id]
  }).onDelete("restrict"),
  index("supplier_invoice_payments_invoice_idx").on(table.businessId, table.storeId, table.supplierInvoiceId)
]);

export const inventoryReorderLevels = sqliteTable("inventory_reorder_levels", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  productId: text("product_id").notNull(),
  reorderPointMicros: integer("reorder_point_micros").notNull(),
  reorderQuantityMicros: integer("reorder_quantity_micros").notNull().default(0),
  updatedByUserId: text("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("inventory_reorder_levels_business_store_product_unique").on(table.businessId, table.storeId, table.productId),
  foreignKey({ name: "inventory_reorder_levels_store_fk", columns: [table.businessId, table.storeId], foreignColumns: [stores.businessId, stores.id] }).onDelete("cascade"),
  foreignKey({ name: "inventory_reorder_levels_product_fk", columns: [table.businessId, table.productId], foreignColumns: [products.businessId, products.id] }).onDelete("cascade"),
  index("inventory_reorder_levels_store_idx").on(table.businessId, table.storeId)
]);


export const inventoryCounts = sqliteTable("inventory_counts", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  countNumber: text("count_number").notNull(),
  status: text("status", { enum: ["draft", "completed", "cancelled"] }).notNull().default("draft"),
  note: text("note"),
  createdByUserId: text("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  completedByUserId: text("completed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  completedAt: integer("completed_at", { mode: "timestamp_ms" })
}, (table) => [
  uniqueIndex("inventory_counts_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("inventory_counts_business_store_id_unique").on(table.businessId, table.storeId, table.id),
  uniqueIndex("inventory_counts_number_unique").on(table.businessId, table.storeId, table.countNumber),
  foreignKey({ name: "inventory_counts_store_fk", columns: [table.businessId, table.storeId], foreignColumns: [stores.businessId, stores.id] }).onDelete("restrict"),
  index("inventory_counts_store_started_idx").on(table.businessId, table.storeId, table.startedAt)
]);

export const inventoryCountItems = sqliteTable("inventory_count_items", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  countId: text("count_id").notNull(),
  productId: text("product_id").notNull(),
  skuSnapshot: text("sku_snapshot").notNull(),
  productNameSnapshot: text("product_name_snapshot").notNull(),
  expectedQuantityMicros: integer("expected_quantity_micros").notNull(),
  countedQuantityMicros: integer("counted_quantity_micros"),
  varianceMicros: integer("variance_micros"),
  countedAt: integer("counted_at", { mode: "timestamp_ms" }),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("inventory_count_items_count_product_unique").on(table.businessId, table.storeId, table.countId, table.productId),
  foreignKey({ name: "inventory_count_items_count_fk", columns: [table.businessId, table.storeId, table.countId], foreignColumns: [inventoryCounts.businessId, inventoryCounts.storeId, inventoryCounts.id] }).onDelete("restrict"),
  foreignKey({ name: "inventory_count_items_product_fk", columns: [table.businessId, table.productId], foreignColumns: [products.businessId, products.id] }).onDelete("restrict"),
  index("inventory_count_items_count_idx").on(table.businessId, table.storeId, table.countId)
]);


export const purchaseOrders = sqliteTable("purchase_orders", {
 id:text("id").primaryKey(),businessId:text("business_id").notNull(),storeId:text("store_id").notNull(),supplierId:text("supplier_id").notNull(),orderNumber:text("order_number").notNull(),
 status:text("status",{enum:["draft","approved","partially_received","received","cancelled"]}).notNull().default("draft"),
 expectedDeliveryDate:text("expected_delivery_date"),notes:text("notes"),totalCostMinor:integer("total_cost_minor").notNull(),idempotencyKey:text("idempotency_key").notNull(),requestFingerprint:text("request_fingerprint").notNull(),
 createdByUserId:text("created_by_user_id").references(()=>users.id,{onDelete:"set null"}),approvedByUserId:text("approved_by_user_id").references(()=>users.id,{onDelete:"set null"}),createdAt:createdAt(),approvedAt:integer("approved_at",{mode:"timestamp_ms"})
},(table)=>[
 uniqueIndex("purchase_orders_business_id_unique").on(table.businessId,table.id),uniqueIndex("purchase_orders_business_store_id_unique").on(table.businessId,table.storeId,table.id),uniqueIndex("purchase_orders_number_unique").on(table.businessId,table.storeId,table.orderNumber),uniqueIndex("purchase_orders_idempotency_unique").on(table.businessId,table.idempotencyKey),
 foreignKey({name:"purchase_orders_store_fk",columns:[table.businessId,table.storeId],foreignColumns:[stores.businessId,stores.id]}).onDelete("restrict"),
 foreignKey({name:"purchase_orders_supplier_fk",columns:[table.businessId,table.supplierId],foreignColumns:[suppliers.businessId,suppliers.id]}).onDelete("restrict"),
 index("purchase_orders_store_status_idx").on(table.businessId,table.storeId,table.status,table.createdAt)
]);
export const purchaseOrderItems = sqliteTable("purchase_order_items",{
 id:text("id").primaryKey(),businessId:text("business_id").notNull(),storeId:text("store_id").notNull(),purchaseOrderId:text("purchase_order_id").notNull(),productId:text("product_id").notNull(),
 productSkuSnapshot:text("product_sku_snapshot").notNull(),productNameSnapshot:text("product_name_snapshot").notNull(),orderedQuantityMicros:integer("ordered_quantity_micros").notNull(),receivedQuantityMicros:integer("received_quantity_micros").notNull().default(0),unitCostMinor:integer("unit_cost_minor").notNull(),lineCostMinor:integer("line_cost_minor").notNull(),createdAt:createdAt()
},(table)=>[
 uniqueIndex("purchase_order_items_order_product_unique").on(table.businessId,table.storeId,table.purchaseOrderId,table.productId),
 foreignKey({name:"purchase_order_items_order_fk",columns:[table.businessId,table.storeId,table.purchaseOrderId],foreignColumns:[purchaseOrders.businessId,purchaseOrders.storeId,purchaseOrders.id]}).onDelete("restrict"),
 foreignKey({name:"purchase_order_items_product_fk",columns:[table.businessId,table.productId],foreignColumns:[products.businessId,products.id]}).onDelete("restrict"),
 index("purchase_order_items_order_idx").on(table.businessId,table.storeId,table.purchaseOrderId)
]);


export const ledgerAccounts = sqliteTable("ledger_accounts", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  accountType: text("account_type", { enum: ["asset", "liability", "equity", "revenue", "expense"] }).notNull(),
  normalBalance: text("normal_balance", { enum: ["debit", "credit"] }).notNull(),
  isSystem: integer("is_system", { mode: "boolean" }).notNull().default(false),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("ledger_accounts_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("ledger_accounts_business_code_unique").on(table.businessId, table.code),
  foreignKey({ name: "ledger_accounts_business_fk", columns: [table.businessId], foreignColumns: [businesses.id] }).onDelete("restrict")
]);

export const journalEntries = sqliteTable("journal_entries", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  entryNumber: text("entry_number").notNull(),
  entryDate: text("entry_date").notNull(),
  description: text("description").notNull(),
  sourceType: text("source_type"),
  sourceId: text("source_id"),
  reversalOfId: text("reversal_of_id"),
  idempotencyKey: text("idempotency_key").notNull(),
  requestFingerprint: text("request_fingerprint").notNull(),
  createdByUserId: text("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("journal_entries_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("journal_entries_business_store_id_unique").on(table.businessId, table.storeId, table.id),
  uniqueIndex("journal_entries_number_unique").on(table.businessId, table.storeId, table.entryNumber),
  uniqueIndex("journal_entries_idempotency_unique").on(table.businessId, table.idempotencyKey),
  uniqueIndex("journal_entries_reversal_unique").on(table.businessId, table.reversalOfId),
  foreignKey({ name: "journal_entries_store_fk", columns: [table.businessId, table.storeId], foreignColumns: [stores.businessId, stores.id] }).onDelete("restrict"),
  foreignKey({ name: "journal_entries_reversal_fk", columns: [table.businessId, table.storeId, table.reversalOfId], foreignColumns: [table.businessId, table.storeId, table.id] }).onDelete("restrict"),
  index("journal_entries_business_date_idx").on(table.businessId, table.storeId, table.entryDate)
]);

export const journalLines = sqliteTable("journal_lines", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  storeId: text("store_id").notNull(),
  journalEntryId: text("journal_entry_id").notNull(),
  accountId: text("account_id").notNull(),
  description: text("description"),
  debitMinor: integer("debit_minor").notNull().default(0),
  creditMinor: integer("credit_minor").notNull().default(0),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("journal_lines_business_id_unique").on(table.businessId, table.id),
  foreignKey({ name: "journal_lines_entry_fk", columns: [table.businessId, table.storeId, table.journalEntryId], foreignColumns: [journalEntries.businessId, journalEntries.storeId, journalEntries.id] }).onDelete("restrict"),
  foreignKey({ name: "journal_lines_account_fk", columns: [table.businessId, table.accountId], foreignColumns: [ledgerAccounts.businessId, ledgerAccounts.id] }).onDelete("restrict"),
  index("journal_lines_entry_idx").on(table.businessId, table.storeId, table.journalEntryId),
  index("journal_lines_account_idx").on(table.businessId, table.accountId)
]);


export const saasPlans = sqliteTable("saas_plans", {
  id: text("id").primaryKey(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  billingMode: text("billing_mode", { enum: ["free", "contact_sales"] }).notNull(),
  billingInterval: text("billing_interval", { enum: ["monthly", "yearly"] }).notNull().default("monthly"),
  monthlyPriceMinor: integer("monthly_price_minor"),
  annualPriceMinor: integer("annual_price_minor"),
  annualMonthsPaid: integer("annual_months_paid"),
  annualAccessMonths: integer("annual_access_months"),
  currencyCode: text("currency_code").notNull().default("INR"),
  trialDays: integer("trial_days").notNull().default(0),
  maxStores: integer("max_stores"),
  maxUsers: integer("max_users"),
  maxProducts: integer("max_products"),
  featureFlags: text("feature_flags", { mode: "json" }).$type<string[]>().notNull().default([]),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex("saas_plans_code_unique").on(table.code)]);

export const businessSubscriptions = sqliteTable("business_subscriptions", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  planId: text("plan_id").notNull().references(() => saasPlans.id, { onDelete: "restrict" }),
  status: text("status", { enum: ["trialing", "active", "past_due", "canceled", "expired"] }).notNull().default("active"),
  startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
  provider: text("provider"),
  providerSubscriptionId: text("provider_subscription_id"),
  providerPlanId: text("provider_plan_id"),
  providerPlanCode: text("provider_plan_code"),
  providerStatus: text("provider_status"),
  gracePeriodEndsAt: integer("grace_period_ends_at", { mode: "timestamp_ms" }),
  currentPeriodStart: integer("current_period_start", { mode: "timestamp_ms" }),
  currentPeriodEnd: integer("current_period_end", { mode: "timestamp_ms" }),
  trialStartedAt: integer("trial_started_at", { mode: "timestamp_ms" }),
  trialEndsAt: integer("trial_ends_at", { mode: "timestamp_ms" }),
  cancelAtPeriodEnd: integer("cancel_at_period_end", { mode: "boolean" }).notNull().default(false),
  canceledAt: integer("canceled_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("business_subscriptions_business_unique").on(table.businessId),
  uniqueIndex("business_subscriptions_id_business_unique").on(table.businessId, table.id),
  index("business_subscriptions_status_idx").on(table.status, table.currentPeriodEnd),
  uniqueIndex("business_subscriptions_provider_subscription_unique").on(table.provider, table.providerSubscriptionId).where(sql`${table.providerSubscriptionId} IS NOT NULL`)
]);

export const subscriptionPlanRequests = sqliteTable("subscription_plan_requests", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  requestedPlanId: text("requested_plan_id").notNull().references(() => saasPlans.id, { onDelete: "restrict" }),
  status: text("status", { enum: ["pending", "approved", "rejected", "cancelled"] }).notNull().default("pending"),
  message: text("message"),
  requestedByUserId: text("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
  reviewedByUserId: text("reviewed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: integer("reviewed_at", { mode: "timestamp_ms" }),
  createdAt: createdAt()
}, (table) => [
  index("subscription_plan_requests_business_status_idx").on(table.businessId, table.status, table.createdAt)
]);

export const subscriptionInvoices = sqliteTable("subscription_invoices", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "restrict" }),
  subscriptionId: text("subscription_id").notNull(),
  invoiceNumber: text("invoice_number").notNull(),
  status: text("status", { enum: ["draft", "open", "paid", "void", "uncollectible"] }).notNull().default("draft"),
  currencyCode: text("currency_code").notNull().default("INR"),
  subtotalMinor: integer("subtotal_minor").notNull(),
  taxMinor: integer("tax_minor").notNull().default(0),
  totalMinor: integer("total_minor").notNull(),
  amountPaidMinor: integer("amount_paid_minor").notNull().default(0),
  periodStart: integer("period_start", { mode: "timestamp_ms" }),
  periodEnd: integer("period_end", { mode: "timestamp_ms" }),
  dueAt: integer("due_at", { mode: "timestamp_ms" }),
  paidAt: integer("paid_at", { mode: "timestamp_ms" }),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("subscription_invoices_business_number_unique").on(table.businessId, table.invoiceNumber),
  foreignKey({ name: "subscription_invoices_subscription_fk", columns: [table.businessId, table.subscriptionId], foreignColumns: [businessSubscriptions.businessId, businessSubscriptions.id] }).onDelete("restrict"),
  index("subscription_invoices_business_created_idx").on(table.businessId, table.createdAt)
]);

export const subscriptionPayments = sqliteTable("subscription_payments", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull(),
  invoiceId: text("invoice_id").notNull(),
  provider: text("provider").notNull(),
  providerPaymentId: text("provider_payment_id"),
  status: text("status", { enum: ["pending", "succeeded", "failed", "refunded"] }).notNull(),
  amountMinor: integer("amount_minor").notNull(),
  currencyCode: text("currency_code").notNull().default("INR"),
  idempotencyKey: text("idempotency_key").notNull(),
  reference: text("reference"),
  createdAt: createdAt()
}, (table) => [
  uniqueIndex("subscription_payments_business_id_unique").on(table.businessId, table.id),
  uniqueIndex("subscription_payments_idempotency_unique").on(table.businessId, table.idempotencyKey),
  uniqueIndex("subscription_payments_provider_payment_unique").on(table.provider, table.providerPaymentId),
  foreignKey({ name: "subscription_payments_invoice_fk", columns: [table.businessId, table.invoiceId], foreignColumns: [subscriptionInvoices.businessId, subscriptionInvoices.id] }).onDelete("restrict"),
  index("subscription_payments_invoice_idx").on(table.businessId, table.invoiceId, table.createdAt)
]);



export const businessSetupProgress = sqliteTable("business_setup_progress", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  stepKey: text("step_key").notNull(),
  payload: text("payload", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  updatedByUserId: text("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("business_setup_progress_business_step_unique").on(table.businessId, table.stepKey),
  index("business_setup_progress_business_idx").on(table.businessId, table.updatedAt)
]);

export const subscriptionWebhookEvents = sqliteTable("subscription_webhook_events", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  providerEventId: text("provider_event_id").notNull(),
  eventType: text("event_type").notNull(),
  payload: text("payload", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
  processingStatus: text("processing_status", { enum: ["received", "processed", "failed"] }).notNull().default("received"),
  processingError: text("processing_error"),
  receivedAt: createdAt(),
  processedAt: integer("processed_at", { mode: "timestamp_ms" })
}, (table) => [
  uniqueIndex("subscription_webhook_events_provider_event_unique").on(table.provider, table.providerEventId),
  index("subscription_webhook_events_status_idx").on(table.processingStatus, table.receivedAt)
]);

export const hardwareDevices = sqliteTable("hardware_devices", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  storeId: text("store_id").notNull(),
  deviceType: text("device_type", { enum: ["barcode_scanner","receipt_printer","cash_drawer","weighing_scale","customer_display","payment_terminal","label_printer"] }).notNull(),
  name: text("name").notNull(),
  manufacturer: text("manufacturer"),
  model: text("model"),
  connectionMode: text("connection_mode", { enum: ["keyboard_wedge","browser_print","local_bridge","serial","usb","network","vendor_sdk"] }).notNull(),
  status: text("status", { enum: ["active","disabled","retired"] }).notNull().default("active"),
  connectionState: text("connection_state", { enum: ["unknown","online"] }).notNull().default("unknown"),
  pairingTokenHash: text("pairing_token_hash").notNull(),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }),
  createdByUserId: text("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  foreignKey({ name: "hardware_devices_store_fk", columns: [table.businessId, table.storeId], foreignColumns: [stores.businessId, stores.id] }).onDelete("cascade"),
  index("hardware_devices_store_idx").on(table.businessId, table.storeId, table.createdAt),
  index("hardware_devices_status_idx").on(table.status, table.lastSeenAt)
]);

export const integrationConnections = sqliteTable("integration_connections", {
  id: text("id").primaryKey(),
  businessId: text("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  providerKey: text("provider_key").notNull(),
  category: text("category", { enum: ["payments","accounting","ecommerce","logistics","messaging","other"] }).notNull(),
  displayName: text("display_name").notNull(),
  status: text("status", { enum: ["configuration_required","disabled"] }).notNull().default("configuration_required"),
  externalAccountRef: text("external_account_ref"),
  settings: text("settings", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
  lastSyncAt: integer("last_sync_at", { mode: "timestamp_ms" }),
  createdByUserId: text("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [
  uniqueIndex("integration_connections_provider_unique").on(table.businessId, table.providerKey),
  index("integration_connections_business_category_idx").on(table.businessId, table.category, table.status)
]);

export const schema = {
  users, businesses, stores, roles, permissions, rolePermissions,
  memberships, membershipStoreAccess, auditEvents, productCategories,
  products, productBarcodes, inventoryMovements, inventoryBalances, inventoryReorderLevels, inventoryCounts, inventoryCountItems,
  storeCounters, sales, saleItems, salePayments,
  suppliers, goodsReceipts, goodsReceiptItems,
  saleReturns, saleReturnItems, saleRefunds,
  storeDaySessions, cashDrawerEvents,
  storeOperatingSchedules, expenses, customers,
  supplierInvoices, supplierInvoicePayments, purchaseOrders, purchaseOrderItems,
  ledgerAccounts, journalEntries, journalLines,
  saasPlans, businessSubscriptions, subscriptionPlanRequests, subscriptionInvoices, subscriptionPayments,
  businessSetupProgress, subscriptionWebhookEvents,
  hardwareDevices, integrationConnections
};
