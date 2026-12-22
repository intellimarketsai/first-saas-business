import {
  boolean,
  char,
  foreignKey,
  index,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

function timestamps() {
  return {
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  };
}

export const membershipStatus = pgEnum("membership_status", [
  "invited",
  "active",
  "suspended",
  "removed"
]);

export const storeAccessMode = pgEnum("store_access_mode", [
  "all_stores",
  "selected_stores"
]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: varchar("email", { length: 320 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: varchar("display_name", { length: 160 }).notNull(),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps()
  },
  (table) => [
    uniqueIndex("users_email_lower_unique").on(sql`lower(${table.email})`)
  ]
);

export const businesses = pgTable(
  "businesses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 180 }).notNull(),
    slug: varchar("slug", { length: 80 }).notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    currencyCode: char("currency_code", { length: 3 }).notNull().default("INR"),
    timeZone: varchar("time_zone", { length: 80 }).notNull().default("Asia/Kolkata"),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps()
  },
  (table) => [
    uniqueIndex("businesses_slug_unique").on(table.slug)
  ]
);

export const stores = pgTable(
  "stores",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 40 }).notNull(),
    name: varchar("name", { length: 180 }).notNull(),
    addressLine1: varchar("address_line_1", { length: 180 }),
    addressLine2: varchar("address_line_2", { length: 180 }),
    city: varchar("city", { length: 100 }),
    state: varchar("state", { length: 100 }),
    postalCode: varchar("postal_code", { length: 20 }),
    countryCode: char("country_code", { length: 2 }).notNull().default("IN"),
    timeZone: varchar("time_zone", { length: 80 }).notNull().default("Asia/Kolkata"),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps()
  },
  (table) => [
    uniqueIndex("stores_business_code_unique").on(table.businessId, table.code),
    uniqueIndex("stores_business_id_unique").on(table.businessId, table.id),
    index("stores_business_active_idx").on(table.businessId, table.isActive)
  ]
);

export const roles = pgTable(
  "roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: varchar("key", { length: 80 }).notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    description: text("description"),
    isSystem: boolean("is_system").notNull().default(true),
    ...timestamps()
  },
  (table) => [uniqueIndex("roles_key_unique").on(table.key)]
);

export const permissions = pgTable(
  "permissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: varchar("key", { length: 100 }).notNull(),
    description: text("description"),
    ...timestamps()
  },
  (table) => [uniqueIndex("permissions_key_unique").on(table.key)]
);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" })
  },
  (table) => [
    primaryKey({ columns: [table.roleId, table.permissionId] }),
    index("role_permissions_permission_idx").on(table.permissionId)
  ]
);

export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    status: membershipStatus("status").notNull().default("invited"),
    storeAccessMode: storeAccessMode("store_access_mode")
      .notNull()
      .default("selected_stores"),
    invitedByUserId: uuid("invited_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    ...timestamps()
  },
  (table) => [
    uniqueIndex("memberships_business_user_unique").on(table.businessId, table.userId),
    uniqueIndex("memberships_business_id_unique").on(table.businessId, table.id),
    index("memberships_user_status_idx").on(table.userId, table.status),
    index("memberships_business_status_idx").on(table.businessId, table.status)
  ]
);

export const membershipStoreAccess = pgTable(
  "membership_store_access",
  {
    businessId: uuid("business_id").notNull(),
    membershipId: uuid("membership_id").notNull(),
    storeId: uuid("store_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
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
  ]
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => businesses.id, { onDelete: "restrict" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    action: varchar("action", { length: 120 }).notNull(),
    entityType: varchar("entity_type", { length: 100 }).notNull(),
    entityId: varchar("entity_id", { length: 120 }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    requestId: varchar("request_id", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index("audit_events_business_created_idx").on(table.businessId, table.createdAt),
    index("audit_events_actor_created_idx").on(table.actorUserId, table.createdAt)
  ]
);

export const schema = {
  users,
  businesses,
  stores,
  roles,
  permissions,
  rolePermissions,
  memberships,
  membershipStoreAccess,
  auditEvents
};
