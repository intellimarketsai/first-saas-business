import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import {
  auditEvents, businesses, membershipStoreAccess, memberships, permissions,
  rolePermissions, roles, stores, users
} from "../../db/schema.js";
import type { VerifiedIdentity } from "../auth/supabase-auth.js";

export class BusinessProvisioningError extends Error {
  constructor(message: string) { super(message); this.name = "BusinessProvisioningError"; }
}
export class BusinessAccessDeniedError extends Error {
  constructor(message = "The user does not have access to this business or store.") {
    super(message); this.name = "BusinessAccessDeniedError";
  }
}

export async function syncSupabaseIdentity(db: any, identity: VerifiedIdentity) {
  if (!identity.emailVerifiedAt) {
    throw new BusinessProvisioningError("An email-verified Supabase account is required.");
  }
  return db.transaction(async (tx: any) => {
    const [profile] = await tx.insert(users).values({
      id: identity.id,
      email: identity.email,
      displayName: identity.displayName,
      emailVerifiedAt: identity.emailVerifiedAt,
      isActive: true
    }).onConflictDoUpdate({
      target: users.id,
      set: {
        email: identity.email,
        displayName: identity.displayName,
        emailVerifiedAt: identity.emailVerifiedAt,
        updatedAt: new Date()
      }
    }).returning();
    const pendingMemberships = await tx.select({
      id: memberships.id, businessId: memberships.businessId
    }).from(memberships).where(and(
      eq(memberships.userId, identity.id), eq(memberships.status, "invited")
    ));
    if (pendingMemberships.length) {
      const now = new Date();
      for (const pending of pendingMemberships) {
        await tx.update(memberships).set({
          status: "active", joinedAt: now, updatedAt: now
        }).where(and(
          eq(memberships.id, pending.id), eq(memberships.userId, identity.id),
          eq(memberships.status, "invited")
        ));
        await tx.insert(auditEvents).values({
          id: randomUUID(), businessId: pending.businessId, actorUserId: identity.id,
          action: "team.invitation_accepted", entityType: "membership", entityId: pending.id,
          metadata: { email: identity.email }
        });
      }
    }
    return profile;
  });
}

function makeSlug(name: string, id: string) {
  const base = name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${base || "business"}-${id.slice(0, 8)}`;
}

function validateInput(input: { businessName: string; storeName: string; storeCode: string; currencyCode?: string; timeZone?: string; }) {
  const businessName = input.businessName.trim();
  const storeName = input.storeName.trim();
  const storeCode = input.storeCode.trim().toUpperCase();
  const currencyCode = (input.currencyCode ?? "INR").trim().toUpperCase();
  const timeZone = input.timeZone ?? "Asia/Kolkata";
  if (!businessName || businessName.length > 180) throw new BusinessProvisioningError("Business name must be between 1 and 180 characters.");
  if (!storeName || storeName.length > 180) throw new BusinessProvisioningError("Store name must be between 1 and 180 characters.");
  if (!storeCode || storeCode.length > 40) throw new BusinessProvisioningError("Store code must be between 1 and 40 characters.");
  if (!/^[A-Z]{3}$/.test(currencyCode)) throw new BusinessProvisioningError("Currency code must be a valid three-letter code.");
  try { new Intl.DateTimeFormat("en", { timeZone }); } catch { throw new BusinessProvisioningError("A valid IANA time zone is required."); }
  return { businessName, storeName, storeCode, currencyCode, timeZone };
}

export async function createBusinessWorkspace(db: any, input: {
  ownerUserId: string; businessName: string; storeName: string; storeCode: string;
  currencyCode?: string; timeZone?: string;
}) {
  const values = validateInput(input);
  const businessId = randomUUID();
  const storeId = randomUUID();
  const membershipId = randomUUID();
  const now = new Date();

  return db.transaction(async (tx: any) => {
    const [owner] = await tx.select({
      id: users.id, isActive: users.isActive, emailVerifiedAt: users.emailVerifiedAt
    }).from(users).where(eq(users.id, input.ownerUserId)).limit(1);
    if (!owner || !owner.isActive || !owner.emailVerifiedAt) {
      throw new BusinessProvisioningError("An active, email-verified account is required to create a business.");
    }

    const [ownerRole] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.key, "owner")).limit(1);
    if (!ownerRole) throw new BusinessProvisioningError("System owner role is missing. Apply database seeds first.");

    const [business] = await tx.insert(businesses).values({
      id: businessId, name: values.businessName, slug: makeSlug(values.businessName, businessId),
      createdByUserId: owner.id, currencyCode: values.currencyCode, timeZone: values.timeZone
    }).returning();

    const [store] = await tx.insert(stores).values({
      id: storeId, businessId, code: values.storeCode, name: values.storeName, timeZone: values.timeZone
    }).returning();

    const [membership] = await tx.insert(memberships).values({
      id: membershipId, businessId, userId: owner.id, roleId: ownerRole.id,
      status: "active", storeAccessMode: "all_stores", joinedAt: now
    }).returning();

    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId, actorUserId: owner.id, action: "business.created",
      entityType: "business", entityId: businessId, metadata: { initialStoreId: storeId }
    });
    return { business, store, membership };
  });
}

export async function resolveBusinessContext(db: any, input: { userId: string; businessId: string; storeId?: string; }) {
  const [membership] = await db.select({
    membershipId: memberships.id, businessId: businesses.id, businessName: businesses.name,
    userId: users.id, roleId: roles.id, roleKey: roles.key, storeAccessMode: memberships.storeAccessMode
  }).from(memberships)
    .innerJoin(businesses, eq(memberships.businessId, businesses.id))
    .innerJoin(users, eq(memberships.userId, users.id))
    .innerJoin(roles, eq(memberships.roleId, roles.id))
    .where(and(
      eq(memberships.userId, input.userId), eq(memberships.businessId, input.businessId),
      eq(memberships.status, "active"), eq(businesses.isActive, true), eq(users.isActive, true)
    )).limit(1);

  if (!membership) throw new BusinessAccessDeniedError();

  if (input.storeId) {
    const [store] = await db.select({ id: stores.id }).from(stores).where(and(
      eq(stores.id, input.storeId), eq(stores.businessId, membership.businessId), eq(stores.isActive, true)
    )).limit(1);
    if (!store) throw new BusinessAccessDeniedError("The requested store is not part of the active business.");

    if (membership.storeAccessMode === "selected_stores") {
      const [access] = await db.select({ storeId: membershipStoreAccess.storeId })
        .from(membershipStoreAccess).where(and(
          eq(membershipStoreAccess.businessId, membership.businessId),
          eq(membershipStoreAccess.membershipId, membership.membershipId),
          eq(membershipStoreAccess.storeId, input.storeId)
        )).limit(1);
      if (!access) throw new BusinessAccessDeniedError("The user is not assigned to the requested store.");
    }
  }

  const permissionRows = await db.select({ key: permissions.key }).from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, membership.roleId));

  return {
    membershipId: membership.membershipId, businessId: membership.businessId,
    businessName: membership.businessName, userId: membership.userId,
    roleKey: membership.roleKey, storeAccessMode: membership.storeAccessMode,
    storeId: input.storeId ?? null, permissions: permissionRows.map((row: { key: string }) => row.key)
  };
}

export function assertPermission(context: { permissions: string[] }, permission: string) {
  if (!context.permissions.includes(permission)) throw new BusinessAccessDeniedError("The user's role does not grant this permission.");
}

export async function listBusinessesForUser(db: any, userId: string) {
  return db.select({
    id: businesses.id, name: businesses.name, slug: businesses.slug,
    isActive: businesses.isActive, currencyCode: businesses.currencyCode,
    timeZone: businesses.timeZone, roleKey: roles.key
  }).from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .innerJoin(businesses, eq(memberships.businessId, businesses.id))
    .innerJoin(roles, eq(memberships.roleId, roles.id))
    .where(and(
      eq(memberships.userId, userId),
      eq(users.isActive, true),
      eq(memberships.status, "active"),
      eq(businesses.isActive, true)
    )).orderBy(asc(businesses.name));
}

export async function listAccessibleStores(db: any, input: {
  userId: string; businessId: string;
}) {
  const context = await resolveBusinessContext(db, input);
  if (context.storeAccessMode === "all_stores") {
    return db.select({
      id: stores.id, businessId: stores.businessId, code: stores.code,
      name: stores.name, timeZone: stores.timeZone, isActive: stores.isActive
    }).from(stores).where(and(
      eq(stores.businessId, input.businessId), eq(stores.isActive, true)
    )).orderBy(asc(stores.name));
  }
  return db.select({
    id: stores.id, businessId: stores.businessId, code: stores.code,
    name: stores.name, timeZone: stores.timeZone, isActive: stores.isActive
  }).from(membershipStoreAccess)
    .innerJoin(stores, and(
      eq(membershipStoreAccess.businessId, stores.businessId),
      eq(membershipStoreAccess.storeId, stores.id)
    )).where(and(
      eq(membershipStoreAccess.businessId, input.businessId),
      eq(membershipStoreAccess.membershipId, context.membershipId),
      eq(stores.isActive, true)
    )).orderBy(asc(stores.name));
}
