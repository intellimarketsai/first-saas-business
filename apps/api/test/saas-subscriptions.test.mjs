import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createTestDatabase } from "./helpers/database.mjs";
import { createBusinessWorkspace, resolveBusinessContext, syncSupabaseIdentity } from "../dist/modules/business/business.service.js";
import { getSubscriptionOverview, startSubscriptionTrial, requestSubscriptionPlan, cancelSubscriptionAtPeriodEnd, reactivateSubscription, assertPlanCapacity, SubscriptionConflictError } from "../dist/modules/saas/subscription.service.js";

test("SaaS subscriptions provision Starter, enforce quotas, support a one-time trial and plan requests",async()=>{
 const {db,close}=await createTestDatabase();const suffix=randomUUID();
 try{
  const userId=randomUUID();await syncSupabaseIdentity(db,{id:userId,email:`saas-${suffix}@example.test`,displayName:"SaaS Owner",emailVerifiedAt:new Date()});
  const workspace=await createBusinessWorkspace(db,{ownerUserId:userId,businessName:"SaaS Test Mart",storeName:"Main",storeCode:`S-${suffix.slice(0,6)}`});
  const context=await resolveBusinessContext(db,{userId,businessId:workspace.business.id});
  const overview=await getSubscriptionOverview(db,context);assert.equal(overview.plan.code,"starter");assert.equal(overview.usage.stores,1);
  await assert.rejects(assertPlanCapacity(db,workspace.business.id,"stores"),SubscriptionConflictError);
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
