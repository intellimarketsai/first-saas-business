import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  auditEvents, memberships, membershipStoreAccess, roles, stores, users
} from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import type { RetailBusinessContext } from "../inventory/inventory.service.js";

const ASSIGNABLE_ROLES = new Set(["admin", "manager", "cashier", "inventory"]);

export class TeamValidationError extends Error {
  constructor(message: string) { super(message); this.name = "TeamValidationError"; }
}
export class TeamConflictError extends Error {
  constructor(message: string) { super(message); this.name = "TeamConflictError"; }
}

export async function listTeamMembers(db: any, context: RetailBusinessContext) {
  assertPermission(context, "members.manage");
  const rows = await db.select({
    membershipId: memberships.id, userId: users.id, email: users.email,
    displayName: users.displayName, roleKey: roles.key, roleName: roles.name,
    status: memberships.status, storeAccessMode: memberships.storeAccessMode,
    joinedAt: memberships.joinedAt, createdAt: memberships.createdAt
  }).from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .innerJoin(roles, eq(memberships.roleId, roles.id))
    .where(eq(memberships.businessId, context.businessId))
    .orderBy(asc(users.displayName));
  const accessRows = await db.select({
    membershipId: membershipStoreAccess.membershipId,
    storeId: stores.id, storeName: stores.name, storeCode: stores.code
  }).from(membershipStoreAccess)
    .innerJoin(stores, and(
      eq(membershipStoreAccess.businessId, stores.businessId),
      eq(membershipStoreAccess.storeId, stores.id)
    )).where(eq(membershipStoreAccess.businessId, context.businessId));
  return rows.map((row: { membershipId: string }) => ({
    ...row,
    stores: accessRows.filter((access: { membershipId: string }) => access.membershipId === row.membershipId)
  }));
}

export async function addTeamMember(db: any, context: RetailBusinessContext, input: {
  email: string; roleKey: string; storeAccessMode: "all_stores" | "selected_stores"; storeIds?: string[];
}) {
  assertPermission(context, "members.manage");
  const email = input.email.trim().toLowerCase();
  const roleKey = input.roleKey.trim();
  const storeIds = [...new Set(input.storeIds ?? [])];
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new TeamValidationError("A valid employee email address is required.");
  }
  if (!ASSIGNABLE_ROLES.has(roleKey)) throw new TeamValidationError("This role cannot be assigned through team management.");
  if (input.storeAccessMode !== "all_stores" && input.storeAccessMode !== "selected_stores") {
    throw new TeamValidationError("Invalid store access mode.");
  }
  if (input.storeAccessMode === "selected_stores" && storeIds.length === 0) {
    throw new TeamValidationError("Select at least one store for restricted access.");
  }
  if (storeIds.length > 50) throw new TeamValidationError("Too many stores were selected.");

  return db.transaction(async (tx: any) => {
    const [user] = await tx.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user || !user.emailVerifiedAt || !user.isActive) {
      throw new TeamValidationError("The employee must first create an account, verify their email and sign in once.");
    }
    const [role] = await tx.select().from(roles).where(eq(roles.key, roleKey)).limit(1);
    if (!role) throw new TeamValidationError("Selected role was not found.");
    const [existing] = await tx.select().from(memberships).where(and(
      eq(memberships.businessId, context.businessId), eq(memberships.userId, user.id)
    )).limit(1);
    if (existing) throw new TeamConflictError("This user already has a membership record in the business.");

    if (input.storeAccessMode === "selected_stores") {
      const matchingStores = await tx.select({ id: stores.id }).from(stores).where(and(
        eq(stores.businessId, context.businessId), inArray(stores.id, storeIds)
      ));
      if (matchingStores.length !== storeIds.length) throw new TeamValidationError("One or more selected stores do not belong to this business.");
    }

    const now = new Date();
    const membershipId = randomUUID();
    const [membership] = await tx.insert(memberships).values({
      id: membershipId, businessId: context.businessId, userId: user.id,
      roleId: role.id, status: "active", storeAccessMode: input.storeAccessMode,
      invitedByUserId: context.userId, joinedAt: now, createdAt: now, updatedAt: now
    }).returning();
    if (input.storeAccessMode === "selected_stores") {
      await tx.insert(membershipStoreAccess).values(storeIds.map((storeId) => ({
        businessId: context.businessId, membershipId, storeId
      })));
    }
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "team.member_added", entityType: "membership", entityId: membershipId,
      metadata: { employeeUserId: user.id, roleKey, storeAccessMode: input.storeAccessMode, storeIds }
    });
    return { membership, user: { id: user.id, email: user.email, displayName: user.displayName }, roleKey };
  });
}

export async function removeTeamMember(db: any, context: RetailBusinessContext, membershipId: string) {
  assertPermission(context, "members.manage");
  return db.transaction(async (tx: any) => {
    const [membership] = await tx.select({
      membership: memberships, roleKey: roles.key
    }).from(memberships).innerJoin(roles, eq(memberships.roleId, roles.id)).where(and(
      eq(memberships.id, membershipId), eq(memberships.businessId, context.businessId)
    )).limit(1);
    if (!membership) throw new TeamValidationError("Team member not found.");
    if (membership.roleKey === "owner") throw new TeamConflictError("The owner membership cannot be removed.");
    if (membership.membership.status === "removed") return { removed: true, replayed: true };
    await tx.update(memberships).set({ status: "removed", updatedAt: new Date() }).where(and(
      eq(memberships.id, membershipId), eq(memberships.businessId, context.businessId)
    ));
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "team.member_removed", entityType: "membership", entityId: membershipId,
      metadata: { employeeUserId: membership.membership.userId }
    });
    return { removed: true, replayed: false };
  });
}

export async function inviteTeamMember(db: any, context: RetailBusinessContext, input: {
  email: string; roleKey: string; storeAccessMode: "all_stores" | "selected_stores";
  storeIds?: string[];
}, inviteUser: (email: string) => Promise<{ id: string; email: string }>) {
  assertPermission(context, "members.manage");
  const email = input.email.trim().toLowerCase();
  const roleKey = input.roleKey.trim();
  const storeIds = [...new Set(input.storeIds ?? [])];
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new TeamValidationError("A valid employee email address is required.");
  }
  if (!ASSIGNABLE_ROLES.has(roleKey)) throw new TeamValidationError("This role cannot be assigned through team management.");
  if (input.storeAccessMode !== "all_stores" && input.storeAccessMode !== "selected_stores") {
    throw new TeamValidationError("Invalid store access mode.");
  }
  if (input.storeAccessMode === "selected_stores" && storeIds.length === 0) {
    throw new TeamValidationError("Select at least one store for restricted access.");
  }
  if (storeIds.length > 50) throw new TeamValidationError("Too many stores were selected.");

  const [role] = await db.select().from(roles).where(eq(roles.key, roleKey)).limit(1);
  if (!role) throw new TeamValidationError("Selected role was not found.");
  if (input.storeAccessMode === "selected_stores") {
    const matchingStores = await db.select({ id: stores.id }).from(stores).where(and(
      eq(stores.businessId, context.businessId), inArray(stores.id, storeIds)
    ));
    if (matchingStores.length !== storeIds.length) throw new TeamValidationError("One or more selected stores do not belong to this business.");
  }

  const [existingUser] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existingUser) {
    if (!existingUser.emailVerifiedAt || !existingUser.isActive) {
      throw new TeamConflictError("An account with this email already exists but is not verified. Ask the employee to verify it, then add them from the team screen.");
    }
    return addTeamMember(db, context, input);
  }

  const invitedUser = await inviteUser(email);
  return db.transaction(async (tx: any) => {
    const [role] = await tx.select().from(roles).where(eq(roles.key, roleKey)).limit(1);
    if (!role) throw new TeamValidationError("Selected role was not found.");
    if (input.storeAccessMode === "selected_stores") {
      const matchingStores = await tx.select({ id: stores.id }).from(stores).where(and(
        eq(stores.businessId, context.businessId), inArray(stores.id, storeIds)
      ));
      if (matchingStores.length !== storeIds.length) throw new TeamValidationError("One or more selected stores do not belong to this business.");
    }
    const [user] = await tx.insert(users).values({
      id: invitedUser.id, email, displayName: email, emailVerifiedAt: null, isActive: true
    }).returning();
    const membershipId = randomUUID();
    const now = new Date();
    const [membership] = await tx.insert(memberships).values({
      id: membershipId, businessId: context.businessId, userId: user.id,
      roleId: role.id, status: "invited", storeAccessMode: input.storeAccessMode,
      invitedByUserId: context.userId, joinedAt: null, createdAt: now, updatedAt: now
    }).returning();
    if (input.storeAccessMode === "selected_stores") {
      await tx.insert(membershipStoreAccess).values(storeIds.map((storeId) => ({
        businessId: context.businessId, membershipId, storeId
      })));
    }
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "team.member_invited", entityType: "membership", entityId: membershipId,
      metadata: { invitedUserId: user.id, roleKey, storeAccessMode: input.storeAccessMode, storeIds }
    });
    return { membership, user: { id: user.id, email: user.email, displayName: user.displayName }, roleKey, invitationSent: true };
  });
}
