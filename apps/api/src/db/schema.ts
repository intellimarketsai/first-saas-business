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
  currencyCode: text("currency_code").notNull().default("INR"),
  timeZone: text("time_zone").notNull().default("Asia/Kolkata"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt()
}, (table) => [uniqueIndex("businesses_slug_unique").on(table.slug)]);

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

export const schema = {
  users, businesses, stores, roles, permissions, rolePermissions,
  memberships, membershipStoreAccess, auditEvents
};
