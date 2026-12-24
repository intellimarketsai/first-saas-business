import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { createTestDatabase } from "./helpers/database.mjs";
import {
  createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity
} from "../dist/modules/business/business.service.js";
import { inviteTeamMember } from "../dist/modules/team/team.service.js";
import { auditEvents, memberships, membershipStoreAccess } from "../dist/db/schema.js";

test("team invitations remain pending until the invited identity verifies and signs in", async () => {
  const { db, close } = await createTestDatabase();
  const suffix = randomUUID();
  const ownerId = randomUUID();
  const inviteeId = randomUUID();
  const email = `invitee-${suffix}@example.test`;
  try {
    await syncSupabaseIdentity(db, {
      id: ownerId, email: `owner-${suffix}@example.test`,
      displayName: "Invitation Owner", emailVerifiedAt: new Date()
    });
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: ownerId, businessName: "Invitation Test Business",
      storeName: "Main Store", storeCode: `INV-${suffix.slice(0, 6)}`
    });
    const context = await resolveBusinessContext(db, {
      userId: ownerId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    let sentTo = "";
    const result = await inviteTeamMember(db, context, {
      email, roleKey: "cashier", storeAccessMode: "selected_stores",
      storeIds: [workspace.store.id]
    }, async (targetEmail) => {
      sentTo = targetEmail;
      return { id: inviteeId, email: targetEmail };
    });

    assert.equal(sentTo, email);
    assert.equal(result.invitationSent, true);
    assert.equal(result.membership.status, "invited");
    const [pending] = await db.select().from(memberships).where(eq(memberships.id, result.membership.id));
    assert.equal(pending.status, "invited");
    assert.equal((await db.select().from(membershipStoreAccess).where(eq(membershipStoreAccess.membershipId, pending.id))).length, 1);

    await syncSupabaseIdentity(db, {
      id: inviteeId, email, displayName: "Verified Invitee", emailVerifiedAt: new Date()
    });
    const [accepted] = await db.select().from(memberships).where(eq(memberships.id, pending.id));
    assert.equal(accepted.status, "active");
    assert.ok(accepted.joinedAt);
    const events = await db.select().from(auditEvents).where(eq(auditEvents.businessId, workspace.business.id));
    assert.ok(events.some((event) => event.action === "team.member_invited"));
    assert.ok(events.some((event) => event.action === "team.invitation_accepted"));
    const inviteeContext = await resolveBusinessContext(db, {
      userId: inviteeId, businessId: workspace.business.id, storeId: workspace.store.id
    });
    assert.equal(inviteeContext.roleKey, "cashier");
    assert.ok(inviteeContext.permissions.includes("pos.sell"));
    assert.ok(!inviteeContext.permissions.includes("members.manage"));
  } finally {
    await close();
  }
});
