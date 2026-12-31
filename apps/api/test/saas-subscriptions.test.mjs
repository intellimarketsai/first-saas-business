import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { getSubscriptionOverview, startSubscriptionTrial, requestSubscriptionPlan, cancelSubscriptionAtPeriodEnd, reactivateSubscription, assertPlanCapacity, SubscriptionConflictError } from "../dist/modules/saas/subscription.service.js";
import { getNewYearPromoState, isNewYearPromoActive } from "../dist/modules/saas/new-year-promo.js";

test("SaaS subscriptions provision Starter, enforce quotas, support a one-time trial and plan requests",async()=>{
 const {db,close}=await createTestDatabase();const suffix=randomUUID();
 try{
  const userId=randomUUID();await syncSupabaseIdentity(db,{id:userId,email:`saas-${suffix}@example.test`,displayName:"SaaS Owner",emailVerifiedAt:new Date()});
  const workspace=await createBusinessWorkspace(db,{ownerUserId:userId,businessName:"SaaS Test Mart",storeName:"Main",storeCode:`S-${suffix.slice(0,6)}`});
  const context=await resolveBusinessContext(db,{userId,businessId:workspace.business.id});
  const overview=await getSubscriptionOverview(db,context,{promoEnabled:"false"});assert.equal(overview.plan.code,"starter");assert.equal(overview.usage.stores,1);
  await assert.rejects(assertPlanCapacity(db,workspace.business.id,"stores",1,{promoEnabled:"false"}),SubscriptionConflictError);
  const trial=await startSubscriptionTrial(db,context);assert.equal(trial.status,"trialing");assert.equal(trial.planCode,"growth");
  await assert.rejects(startSubscriptionTrial(db,context),SubscriptionConflictError);
  const request=await requestSubscriptionPlan(db,context,{planCode:"scale",message:"Need additional branches"});assert.equal(request.status,"pending");
  await assert.rejects(requestSubscriptionPlan(db,context,{planCode:"growth"}),SubscriptionConflictError);
 }finally{await close();}
});

test("free Starter cannot be canceled and paid-period cancellation can be reversed",async()=>{
 const {db,close}=await createTestDatabase();const suffix=randomUUID();
 try{
  const userId=randomUUID();await syncSupabaseIdentity(db,{id:userId,email:`saas-cancel-${suffix}@example.test`,displayName:"Owner",emailVerifiedAt:new Date()});
  const workspace=await createBusinessWorkspace(db,{ownerUserId:userId,businessName:"Cancel Test",storeName:"Main",storeCode:`C-${suffix.slice(0,6)}`});
  const context=await resolveBusinessContext(db,{userId,businessId:workspace.business.id});
  await assert.rejects(cancelSubscriptionAtPeriodEnd(db,context),SubscriptionConflictError);
  const trial=await startSubscriptionTrial(db,context);
  const {businessSubscriptions}=await import("../dist/db/schema.js");
  const {eq}=await import("drizzle-orm");
  await db.update(businessSubscriptions).set({status:"active",currentPeriodEnd:new Date(Date.now()+86400000)}).where(eq(businessSubscriptions.businessId,workspace.business.id));
  assert.equal((await cancelSubscriptionAtPeriodEnd(db,context)).cancelAtPeriodEnd,true);
  assert.equal((await reactivateSubscription(db,context)).cancelAtPeriodEnd,false);
 }finally{await close();}
});


test("New Year promo grants runtime Scale entitlements without Razorpay credentials and ends at the exact IST cutoff", async () => {
 const start = new Date("2027-01-01T00:00:00+05:30");
 const end = new Date("2027-02-01T00:00:00+05:30");
 assert.equal(isNewYearPromoActive(new Date(start.getTime()-1), "true"), false);
 assert.equal(isNewYearPromoActive(start, "true"), true);
 assert.equal(isNewYearPromoActive(new Date(end.getTime()-1), "true"), true);
 assert.equal(isNewYearPromoActive(end, "true"), false);
 assert.equal(isNewYearPromoActive(start, "false"), false);
 assert.deepEqual(getNewYearPromoState(end, "true"), {
  active: false, startAt: "2027-01-01T00:00:00+05:30", endAt: "2027-02-01T00:00:00+05:30",
  planCode: "scale", remainingDays: 0
 });

 const {db,close}=await createTestDatabase();const suffix=randomUUID();
 try {
  const userId=randomUUID();
  await syncSupabaseIdentity(db,{id:userId,email:`promo-${suffix}@example.test`,displayName:"Promo Owner",emailVerifiedAt:new Date()});
  const workspace=await createBusinessWorkspace(db,{ownerUserId:userId,businessName:"New Year Promo Mart",storeName:"Main",storeCode:`P-${suffix.slice(0,6)}`});
  const context=await resolveBusinessContext(db,{userId,businessId:workspace.business.id});
  const before=await getSubscriptionOverview(db,context,{now:start,promoEnabled:"true"});
  assert.equal(before.plan.code,"scale");
  assert.equal(before.promo.active,true);
  for (const feature of ["pos","inventory","purchasing","sales","reports","accounting","ai_agents","multi_store","priority_support","crm"]) {
   assert.ok(before.plan.featureFlags.includes(feature), `expected Scale promo feature ${feature}`);
  }
  assert.equal(before.subscription.status,"expired","promo must not rewrite the stored subscription status");
  await assertPlanCapacity(db,workspace.business.id,"stores",1,{now:start,promoEnabled:"true"});
  await assertPlanCapacity(db,workspace.business.id,"users",1,{now:start,promoEnabled:"true"});
  await assertPlanCapacity(db,workspace.business.id,"products",1,{now:start,promoEnabled:"true"});

  const after=await getSubscriptionOverview(db,context,{now:end,promoEnabled:"true"});
  assert.equal(after.promo.active,false);
  assert.equal(after.plan.code,"starter");
  await assert.rejects(
   assertPlanCapacity(db,workspace.business.id,"stores",1,{now:end,promoEnabled:"true"}),
   SubscriptionConflictError
  );
 } finally { await close(); }
});
