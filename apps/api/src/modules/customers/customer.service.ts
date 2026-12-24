import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { auditEvents, customers, saleReturns, sales } from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import type { RetailBusinessContext } from "../inventory/inventory.service.js";

export class CustomerValidationError extends Error {
  constructor(message: string) { super(message); this.name = "CustomerValidationError"; }
}
export class CustomerConflictError extends Error {
  constructor(message: string) { super(message); this.name = "CustomerConflictError"; }
}

function normalizeCustomer(input: { name: string; phone?: string | null; email?: string | null; notes?: string | null }) {
  const name = input.name.trim();
  const phone = input.phone?.trim() || null;
  const email = input.email?.trim().toLowerCase() || null;
  const notes = input.notes?.trim() || null;
  if (!name || name.length > 180) throw new CustomerValidationError("Customer name is required and must be at most 180 characters.");
  if (phone && phone.length > 40) throw new CustomerValidationError("Customer phone number is too long.");
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new CustomerValidationError("Customer email address is invalid.");
  if (notes && notes.length > 1000) throw new CustomerValidationError("Customer notes are too long.");
  return { name, phone, email, notes };
}

export async function createCustomer(db: any, context: RetailBusinessContext, input: {
  name: string; phone?: string | null; email?: string | null; notes?: string | null; idempotencyKey: string;
}) {
  assertPermission(context, "customers.write");
  const normalized = normalizeCustomer(input);
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey || idempotencyKey.length > 160) throw new CustomerValidationError("An idempotency key of 1 to 160 characters is required.");
  const fingerprint = createHash("sha256").update(JSON.stringify({ businessId: context.businessId, ...normalized })).digest("hex");
  return db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(customers).where(and(eq(customers.businessId, context.businessId), eq(customers.idempotencyKey, idempotencyKey))).limit(1);
    if (existing) {
      if (existing.requestFingerprint !== fingerprint) throw new CustomerConflictError("The customer idempotency key was already used for a different request.");
      return { customer: existing, replayed: true };
    }
    const id = randomUUID();
    const [customer] = await tx.insert(customers).values({ id, businessId: context.businessId, ...normalized, isActive: true, idempotencyKey, requestFingerprint: fingerprint }).returning();
    await tx.insert(auditEvents).values({ id: randomUUID(), businessId: context.businessId, actorUserId: context.userId, action: "customer.created", entityType: "customer", entityId: id, metadata: { hasPhone: Boolean(normalized.phone), hasEmail: Boolean(normalized.email) } });
    return { customer, replayed: false };
  });
}

export async function updateCustomer(db: any, context: RetailBusinessContext, customerId: string, input: {
  name?: string; phone?: string | null; email?: string | null; notes?: string | null; isActive?: boolean;
}) {
  assertPermission(context, "customers.write");
  const allowed = ["name", "phone", "email", "notes", "isActive"];
  if (!Object.keys(input).length || Object.keys(input).some((key) => !allowed.includes(key))) throw new CustomerValidationError("Provide at least one supported customer field.");
  if (input.isActive !== undefined && typeof input.isActive !== "boolean") throw new CustomerValidationError("Customer active status must be boolean.");
  const [existing] = await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.businessId, context.businessId))).limit(1);
  if (!existing) return null;
  const normalized = normalizeCustomer({
    name: input.name ?? existing.name,
    phone: input.phone === undefined ? existing.phone : input.phone,
    email: input.email === undefined ? existing.email : input.email,
    notes: input.notes === undefined ? existing.notes : input.notes
  });
  return db.transaction(async (tx: any) => {
    const [customer] = await tx.update(customers).set({ ...normalized, ...(input.isActive === undefined ? {} : { isActive: input.isActive }), updatedAt: new Date() })
      .where(and(eq(customers.id, customerId), eq(customers.businessId, context.businessId))).returning();
    await tx.insert(auditEvents).values({ id: randomUUID(), businessId: context.businessId, actorUserId: context.userId, action: input.isActive === false ? "customer.archived" : input.isActive === true ? "customer.reactivated" : "customer.updated", entityType: "customer", entityId: customerId, metadata: { changedFields: Object.keys(input).filter((key) => key !== "phone" && key !== "email" && key !== "notes") } });
    return customer;
  });
}

export async function listCustomers(db: any, context: RetailBusinessContext, query?: string, options: { includeInactive?: boolean } = {}) {
  assertPermission(context, "sales.read");
  const search = query?.trim();
  const conditions = [eq(customers.businessId, context.businessId)];
  if (!options.includeInactive) conditions.push(eq(customers.isActive, true));
  if (search) {
    const pattern = `%${search}%`;
    conditions.push(or(like(customers.name, pattern), like(customers.phone, pattern), like(customers.email, pattern)) as any);
  }
  const rows = await db.select().from(customers).where(and(...conditions)).orderBy(asc(customers.name)).limit(250);
  const ids = rows.map((row: { id: string }) => row.id);
  if (!ids.length) return [];
  const totals = await db.select({
    customerId: sales.customerId,
    orderCount: sql<number>`count(*)`,
    lifetimeSpendMinor: sql<number>`coalesce(sum(${sales.totalMinor}), 0)`
  }).from(sales).where(and(eq(sales.businessId, context.businessId), inArray(sales.customerId, ids))).groupBy(sales.customerId);
  const metrics = new Map<string, { orderCount: number; lifetimeSpendMinor: number }>();
  for (const row of totals) {
    if (row.customerId) metrics.set(row.customerId, {
      orderCount: Number(row.orderCount),
      lifetimeSpendMinor: Number(row.lifetimeSpendMinor)
    });
  }
  return rows.map((customer: any) => {
    const metric = metrics.get(customer.id) ?? { orderCount: 0, lifetimeSpendMinor: 0 };
    return { ...customer, orderCount: metric.orderCount, lifetimeSpendMinor: metric.lifetimeSpendMinor };
  });
}

export async function getCustomer(db: any, context: RetailBusinessContext, customerId: string) {
  assertPermission(context, "sales.read");
  const [customer] = await db.select().from(customers).where(and(eq(customers.id, customerId), eq(customers.businessId, context.businessId))).limit(1);
  if (!customer) return null;
  const [saleMetrics] = await db.select({
    orderCount: sql<number>`count(*)`,
    grossSpendMinor: sql<number>`coalesce(sum(${sales.totalMinor}), 0)`,
    lastPurchaseAt: sql<number | null>`max(${sales.createdAt})`
  }).from(sales).where(and(eq(sales.businessId, context.businessId), eq(sales.customerId, customerId)));
  const [refundMetrics] = await db.select({
    refundedMinor: sql<number>`coalesce(sum(${saleReturns.refundTotalMinor}), 0)`
  }).from(saleReturns).innerJoin(sales, and(eq(sales.id, saleReturns.saleId), eq(sales.businessId, saleReturns.businessId)))
    .where(and(eq(sales.businessId, context.businessId), eq(sales.customerId, customerId)));
  const customerSales = await db.select().from(sales).where(and(eq(sales.businessId, context.businessId), eq(sales.customerId, customerId))).orderBy(desc(sales.createdAt)).limit(100);
  const saleIds = customerSales.map((sale: { id: string }) => sale.id);
  const customerReturns = saleIds.length ? await db.select().from(saleReturns).where(and(eq(saleReturns.businessId, context.businessId), inArray(saleReturns.saleId, saleIds))).orderBy(desc(saleReturns.createdAt)) : [];
  const orderCount = saleMetrics?.orderCount ?? 0;
  const grossSpendMinor = saleMetrics?.grossSpendMinor ?? 0;
  const refundedMinor = refundMetrics?.refundedMinor ?? 0;
  return {
    customer, sales: customerSales, returns: customerReturns,
    metrics: {
      orderCount, grossSpendMinor, refundedMinor,
      netSpendMinor: Math.max(0, grossSpendMinor - refundedMinor),
      averageOrderMinor: orderCount ? Math.round(grossSpendMinor / orderCount) : 0,
      lastPurchaseAt: saleMetrics?.lastPurchaseAt ?? null
    }
  };
}
