import { createHash, randomUUID } from "node:crypto";
import { and, asc, eq, like, or } from "drizzle-orm";
import { auditEvents, customers, sales } from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import type { RetailBusinessContext } from "../inventory/inventory.service.js";

export class CustomerValidationError extends Error {
  constructor(message: string) { super(message); this.name = "CustomerValidationError"; }
}
export class CustomerConflictError extends Error {
  constructor(message: string) { super(message); this.name = "CustomerConflictError"; }
}

export async function createCustomer(db: any, context: RetailBusinessContext, input: {
  name: string; phone?: string | null; email?: string | null; notes?: string | null; idempotencyKey: string;
}) {
  assertPermission(context, "customers.write");
  const name = input.name.trim();
  const phone = input.phone?.trim() || null;
  const email = input.email?.trim().toLowerCase() || null;
  const notes = input.notes?.trim() || null;
  const idempotencyKey = input.idempotencyKey.trim();
  if (!name || name.length > 180) throw new CustomerValidationError("Customer name is required and must be at most 180 characters.");
  if (phone && phone.length > 40) throw new CustomerValidationError("Customer phone number is too long.");
  if (email && (email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))) {
    throw new CustomerValidationError("Customer email address is invalid.");
  }
  if (notes && notes.length > 1000) throw new CustomerValidationError("Customer notes are too long.");
  if (!idempotencyKey || idempotencyKey.length > 160) throw new CustomerValidationError("An idempotency key of 1 to 160 characters is required.");
  const fingerprint = createHash("sha256").update(JSON.stringify({
    businessId: context.businessId, name, phone, email, notes
  })).digest("hex");

  return db.transaction(async (tx: any) => {
    const [existing] = await tx.select().from(customers).where(and(
      eq(customers.businessId, context.businessId),
      eq(customers.idempotencyKey, idempotencyKey)
    )).limit(1);
    if (existing) {
      if (existing.requestFingerprint !== fingerprint) throw new CustomerConflictError("The customer idempotency key was already used for a different request.");
      return { customer: existing, replayed: true };
    }
    const id = randomUUID();
    const [customer] = await tx.insert(customers).values({
      id, businessId: context.businessId, name, phone, email, notes,
      isActive: true, idempotencyKey, requestFingerprint: fingerprint
    }).returning();
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "customer.created", entityType: "customer", entityId: id,
      metadata: { name, hasPhone: Boolean(phone), hasEmail: Boolean(email) }
    });
    return { customer, replayed: false };
  });
}

export async function listCustomers(db: any, context: RetailBusinessContext, query?: string) {
  assertPermission(context, "sales.read");
  const search = query?.trim();
  const conditions = [eq(customers.businessId, context.businessId), eq(customers.isActive, true)];
  if (search) {
    const pattern = `%${search}%`;
    conditions.push(or(
      like(customers.name, pattern), like(customers.phone, pattern), like(customers.email, pattern)
    ) as any);
  }
  return db.select().from(customers).where(and(...conditions)).orderBy(asc(customers.name)).limit(250);
}

export async function getCustomer(db: any, context: RetailBusinessContext, customerId: string) {
  assertPermission(context, "sales.read");
  const [customer] = await db.select().from(customers).where(and(
    eq(customers.id, customerId), eq(customers.businessId, context.businessId)
  )).limit(1);
  if (!customer) return null;
  const customerSales = await db.select().from(sales).where(and(
    eq(sales.businessId, context.businessId), eq(sales.customerId, customerId)
  )).orderBy(asc(sales.createdAt));
  return { customer, sales: customerSales };
}
