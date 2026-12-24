import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  auditEvents, businesses, businessSetupProgress, customers, hardwareDevices,
  inventoryMovements, memberships, products, stores, suppliers
} from "../../db/schema.js";
import { BusinessAccessDeniedError } from "../business/business.service.js";

export class SetupValidationError extends Error { constructor(message: string) { super(message); this.name = "SetupValidationError"; } }
const allowedSteps = new Set(["business_profile", "store_profile", "catalogue", "opening_stock", "suppliers", "customers", "team", "finance", "pos_test", "hardware"]);
function requireOwner(context: any) {
  if (context.roleKey !== "owner" && context.roleKey !== "admin") {
    throw new BusinessAccessDeniedError("Only a business owner or administrator can change onboarding settings.");
  }
}
async function count(db: any, table: any, where: any) {
  const [row] = await db.select({ value: sql<number>`count(*)` }).from(table).where(where);
  return Number(row?.value ?? 0);
}
export async function updateBusinessProfile(db: any, context: any, input: {
  businessType?: string | null; legalName?: string | null; phone?: string | null; email?: string | null; gstin?: string | null;
}) {
  requireOwner(context);
  const allowedTypes = ["supermarket", "grocery", "department_store", "convenience_store", "other"];
  if (input.businessType && !allowedTypes.includes(input.businessType)) throw new SetupValidationError("Choose a supported business type.");
  if (input.phone && !/^[+0-9 ()-]{7,24}$/.test(input.phone)) throw new SetupValidationError("Enter a valid business phone number.");
  if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) throw new SetupValidationError("Enter a valid business email.");
  if (input.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(input.gstin.toUpperCase())) throw new SetupValidationError("Enter a valid 15-character GSTIN.");
  const [business] = await db.select().from(businesses).where(eq(businesses.id, context.businessId)).limit(1);
  if (!business) throw new SetupValidationError("Business not found.");
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  for (const key of ["businessType", "legalName", "phone", "email", "gstin"] as const) {
    if (input[key] !== undefined) patch[key] = input[key]?.trim() || null;
  }
  await db.transaction(async (tx: any) => {
    await tx.update(businesses).set(patch).where(eq(businesses.id, context.businessId));
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "business.profile_updated", entityType: "business", entityId: context.businessId,
      metadata: { fields: Object.keys(input) }
    });
  });
  const [updated] = await db.select().from(businesses).where(eq(businesses.id, context.businessId)).limit(1);
  return updated;
}
export async function saveSetupStep(db: any, context: any, stepKey: string, payload: Record<string, unknown>) {
  requireOwner(context);
  if (!allowedSteps.has(stepKey)) throw new SetupValidationError("Unknown setup step.");
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).length > 20) throw new SetupValidationError("Setup step data must be a small object.");
  const serialized = JSON.stringify(payload);
  if (serialized.length > 10000) throw new SetupValidationError("Setup step data exceeds the 10 KB limit.");
  for (const value of Object.values(payload)) {
    if (typeof value === "string" && value.length > 1000) throw new SetupValidationError("A setup value is too long.");
    if (value !== null && !["string", "number", "boolean"].includes(typeof value)) throw new SetupValidationError("Nested objects and files are not accepted in setup step data.");
  }
  const now = new Date();
  const [existing] = await db.select().from(businessSetupProgress)
    .where(and(eq(businessSetupProgress.businessId, context.businessId), eq(businessSetupProgress.stepKey, stepKey))).limit(1);
  if (existing) {
    await db.update(businessSetupProgress).set({ payload, completedAt: now, updatedByUserId: context.userId, updatedAt: now })
      .where(eq(businessSetupProgress.id, existing.id));
  } else {
    await db.insert(businessSetupProgress).values({
      id: randomUUID(), businessId: context.businessId, stepKey, payload,
      completedAt: now, updatedByUserId: context.userId
    });
  }
  await db.insert(auditEvents).values({
    id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
    action: "business.setup_step_saved", entityType: "business_setup_progress",
    entityId: stepKey, metadata: { stepKey }
  });
  return { stepKey, completedAt: now };
}
export async function getSetupReadiness(db: any, context: any) {
  const [business] = await db.select().from(businesses).where(eq(businesses.id, context.businessId)).limit(1);
  const [store] = await db.select().from(stores).where(and(eq(stores.businessId, context.businessId), eq(stores.id, context.storeId))).limit(1);
  const progressRows = await db.select().from(businessSetupProgress).where(eq(businessSetupProgress.businessId, context.businessId));
  const productCount = await count(db, products, and(eq(products.businessId, context.businessId), eq(products.isActive, true)));
  const openingMovementCount = await count(db, inventoryMovements, and(
    eq(inventoryMovements.businessId, context.businessId),
    sql`${inventoryMovements.movementType} IN ('opening','purchase_receipt')`
  ));
  const supplierCount = await count(db, suppliers, eq(suppliers.businessId, context.businessId));
  const customerCount = await count(db, customers, eq(customers.businessId, context.businessId));
  const staffCount = await count(db, memberships, and(eq(memberships.businessId, context.businessId), eq(memberships.status, "active")));
  const hardwareCount = await count(db, hardwareDevices, and(eq(hardwareDevices.businessId, context.businessId), eq(hardwareDevices.storeId, context.storeId), eq(hardwareDevices.status, "active")));
  const saved = new Map<string, any>(progressRows.map((row: any): [string, any] => [row.stepKey, row]));
  const steps = [
    { key: "business_profile", title: "Business profile", required: true, complete: Boolean(business?.name && business?.businessType), href: "/setup" },
    { key: "store_profile", title: "Store details", required: true, complete: Boolean(store?.name && store?.code), href: "/stores" },
    { key: "catalogue", title: "Add products", required: true, complete: productCount > 0, href: "/products", detail: productCount + " active products" },
    { key: "opening_stock", title: "Enter opening stock", required: true, complete: openingMovementCount > 0, href: "/inventory", detail: openingMovementCount + " stock movements" },
    { key: "suppliers", title: "Add suppliers", required: false, complete: supplierCount > 0, href: "/purchasing", detail: supplierCount + " suppliers" },
    { key: "customers", title: "Import customers", required: false, complete: customerCount > 0, href: "/customers", detail: customerCount + " customers" },
    { key: "team", title: "Invite staff", required: false, complete: staffCount > 1, href: "/team", detail: Math.max(0, staffCount - 1) + " staff members" },
    { key: "finance", title: "Review opening balances", required: false, complete: Boolean(saved.get("finance")?.completedAt), href: "/accounting" },
    { key: "hardware", title: "Configure POS hardware", required: false, complete: hardwareCount > 0, href: "/integrations", detail: hardwareCount + " devices registered" },
    { key: "pos_test", title: "Complete POS test bill", required: true, complete: Boolean(saved.get("pos_test")?.completedAt), href: "/pos" }
  ];
  const required = steps.filter((step) => step.required);
  const completedRequired = required.filter((step) => step.complete).length;
  return {
    business: business ? { id: business.id, name: business.name, businessType: business.businessType, legalName: business.legalName, phone: business.phone, email: business.email, gstin: business.gstin } : null,
    store: store ? { id: store.id, code: store.code, name: store.name, addressLine1: store.addressLine1, city: store.city, state: store.state, postalCode: store.postalCode, countryCode: store.countryCode, timeZone: store.timeZone } : null,
    steps, requiredSteps: required.length, completedRequiredSteps: completedRequired,
    readyForGoLive: completedRequired === required.length,
    progressPercent: Math.round((completedRequired / required.length) * 100)
  };
}
