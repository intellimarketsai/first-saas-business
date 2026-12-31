import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { auditEvents, businessSubscriptions, businesses, memberships, products, saasPlans, stores, subscriptionInvoices, subscriptionPlanRequests } from "../../db/schema.js";
import { BusinessAccessDeniedError } from "../business/business.service.js";
import { cancelRazorpaySubscription } from "./razorpay.service.js";
import { getNewYearPromoState, isNewYearPromoActive } from "./new-year-promo.js";

export class SubscriptionValidationError extends Error {
  constructor(message: string) { super(message); this.name = "SubscriptionValidationError"; }
}
export class SubscriptionConflictError extends Error {
  constructor(message: string) { super(message); this.name = "SubscriptionConflictError"; }
}
function requireOwner(context: any) {
  if (context.roleKey !== "owner" && context.roleKey !== "admin") throw new BusinessAccessDeniedError("Only a business owner or administrator can manage billing.");
}
async function ensureSubscription(db: any, businessId: string) {
  let [subscription] = await db.select().from(businessSubscriptions).where(eq(businessSubscriptions.businessId,businessId)).limit(1);
  if (!subscription) {
    const now = new Date();
    await db.insert(businessSubscriptions).values({id:randomUUID(),businessId,planId:"plan_starter",status:"expired",startsAt:now}).onConflictDoNothing();
    [subscription] = await db.select().from(businessSubscriptions).where(eq(businessSubscriptions.businessId,businessId)).limit(1);
  }
  if (subscription?.status === "trialing" && subscription.trialEndsAt && subscription.trialEndsAt <= new Date()) {
    const now = new Date();
    const hasMandate = subscription.provider === "razorpay" && Boolean(subscription.providerSubscriptionId) &&
      ["authenticated", "active", "pending", "halted"].includes(subscription.providerStatus ?? "");
    await db.update(businessSubscriptions).set({
      ...(hasMandate ? {} : { planId: "plan_starter" }),
      status: hasMandate ? "past_due" : "expired",
      trialEndsAt: subscription.trialEndsAt,
      currentPeriodStart: hasMandate ? subscription.currentPeriodStart : null,
      currentPeriodEnd: hasMandate ? subscription.trialEndsAt : null,
      gracePeriodEndsAt: hasMandate ? new Date(now.getTime() + 3 * 86400000) : null,
      cancelAtPeriodEnd: false, updatedAt: now
    }).where(eq(businessSubscriptions.id,subscription.id));
    [subscription] = await db.select().from(businessSubscriptions).where(eq(businessSubscriptions.businessId,businessId)).limit(1);
  }
  if (subscription?.status === "past_due" && subscription.gracePeriodEndsAt && subscription.gracePeriodEndsAt <= new Date()) {
    await db.update(businessSubscriptions).set({ status: "expired", gracePeriodEndsAt: null, updatedAt: new Date() })
      .where(eq(businessSubscriptions.id, subscription.id));
    [subscription] = await db.select().from(businessSubscriptions).where(eq(businessSubscriptions.businessId,businessId)).limit(1);
  }
  if (subscription?.status === "active" && subscription.cancelAtPeriodEnd && subscription.currentPeriodEnd && subscription.currentPeriodEnd <= new Date()) {
    await db.update(businessSubscriptions).set({status:"canceled",canceledAt:new Date(),updatedAt:new Date()}).where(eq(businessSubscriptions.id,subscription.id));
    [subscription] = await db.select().from(businessSubscriptions).where(eq(businessSubscriptions.businessId,businessId)).limit(1);
  }
  return subscription;
}
export async function listSubscriptionPlans(db: any) {
  return db.select().from(saasPlans).where(eq(saasPlans.isActive,true)).orderBy(saasPlans.sortOrder);
}
export async function getSubscriptionOverview(
  db: any,
  context: any,
  options: { now?: Date; promoEnabled?: string } = {}
) {
  if (!context.permissions.includes("billing.manage")) throw new BusinessAccessDeniedError("Billing access is restricted to business owners and administrators.");
  const now = options.now ?? new Date();
  const promo = getNewYearPromoState(now, options.promoEnabled);
  const subscription = promo.active
    ? (await db.select().from(businessSubscriptions).where(eq(businessSubscriptions.businessId,context.businessId)).limit(1))[0]
    : await ensureSubscription(db,context.businessId);
  if (!subscription) throw new SubscriptionConflictError("The business subscription record is unavailable.");
  const [storedPlan] = await db.select().from(saasPlans).where(eq(saasPlans.id,subscription.planId)).limit(1);
  const [scalePlan] = promo.active
    ? await db.select().from(saasPlans).where(eq(saasPlans.code,"scale")).limit(1)
    : [undefined];
  const plan = promo.active && scalePlan
    ? { ...scalePlan, featureFlags: [...new Set([...(scalePlan.featureFlags ?? []), "crm"])] }
    : storedPlan;
  if (!plan) throw new SubscriptionConflictError("The effective subscription plan is unavailable.");
  const [storesCount] = await db.select({count:sql<number>`count(*)`}).from(stores).where(and(eq(stores.businessId,context.businessId),eq(stores.isActive,true)));
  const [usersCount] = await db.select({count:sql<number>`count(*)`}).from(memberships).where(and(eq(memberships.businessId,context.businessId),sql`${memberships.status} IN ('active','invited')`));
  const [productsCount] = await db.select({count:sql<number>`count(*)`}).from(products).where(and(eq(products.businessId,context.businessId),eq(products.isActive,true)));
  const requests = await db.select({id:subscriptionPlanRequests.id,status:subscriptionPlanRequests.status,message:subscriptionPlanRequests.message,createdAt:subscriptionPlanRequests.createdAt,planName:saasPlans.name,planCode:saasPlans.code}).from(subscriptionPlanRequests).innerJoin(saasPlans,eq(subscriptionPlanRequests.requestedPlanId,saasPlans.id)).where(eq(subscriptionPlanRequests.businessId,context.businessId)).orderBy(desc(subscriptionPlanRequests.createdAt)).limit(10);
  return {subscription,plan,promo,usage:{stores:Number(storesCount.count),users:Number(usersCount.count),products:Number(productsCount.count)},requests};
}
export async function listSubscriptionInvoices(db:any,context:any) {
  if (!context.permissions.includes("billing.manage")) throw new SubscriptionValidationError("Billing access is restricted to business owners and administrators.");
  return db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.businessId,context.businessId)).orderBy(desc(subscriptionInvoices.createdAt)).limit(100);
}
export async function startSubscriptionTrial(db:any,context:any) {
  requireOwner(context);
  const subscription=await ensureSubscription(db,context.businessId);
  if(subscription.trialStartedAt) throw new SubscriptionConflictError("The introductory trial has already been used for this business.");
  const [plan]=await db.select().from(saasPlans).where(eq(saasPlans.code,"growth")).limit(1);
  if(!plan || plan.trialDays<=0) throw new SubscriptionConflictError("A trial is not currently available.");
  const now=new Date(), trialEndsAt=new Date(now.getTime()+plan.trialDays*86400000);
  await db.transaction(async(tx:any)=>{
    await tx.update(businessSubscriptions).set({planId:plan.id,status:"trialing",startsAt:now,trialStartedAt:now,trialEndsAt,currentPeriodStart:now,currentPeriodEnd:trialEndsAt,cancelAtPeriodEnd:false,canceledAt:null,updatedAt:now}).where(eq(businessSubscriptions.id,subscription.id));
    await tx.insert(auditEvents).values({id:randomUUID(),businessId:context.businessId,actorUserId:context.userId,action:"subscription.trial_started",entityType:"business_subscription",entityId:subscription.id,metadata:{planCode:plan.code,trialDays:plan.trialDays}});
  });
  return {status:"trialing",planCode:plan.code,trialEndsAt};
}
export async function requestSubscriptionPlan(db:any,context:any,input:{planCode:string;message?:string}) {
  requireOwner(context);
  const message=input.message?.trim()||null;
  if(message && message.length>1000) throw new SubscriptionValidationError("The billing request message is too long.");
  const [plan]=await db.select().from(saasPlans).where(and(eq(saasPlans.code,input.planCode),eq(saasPlans.isActive,true))).limit(1);
  if(!plan) throw new SubscriptionValidationError("The requested plan is unavailable.");
  if(plan.billingMode!=="contact_sales") throw new SubscriptionValidationError("This plan does not support a sales-assisted activation request.");
  const subscription=await ensureSubscription(db,context.businessId);
  const starterReactivation=plan.code==="starter" && subscription.planId===plan.id && subscription.status==="expired";
  if(subscription.planId===plan.id && !starterReactivation) throw new SubscriptionConflictError("This business is already on the selected plan.");
  const [pending]=await db.select({id:subscriptionPlanRequests.id}).from(subscriptionPlanRequests).where(and(eq(subscriptionPlanRequests.businessId,context.businessId),eq(subscriptionPlanRequests.status,"pending"))).limit(1);
  if(pending) throw new SubscriptionConflictError("A plan request is already pending for this business.");
  const id=randomUUID(),now=new Date();
  await db.transaction(async(tx:any)=>{
    await tx.insert(subscriptionPlanRequests).values({id,businessId:context.businessId,requestedPlanId:plan.id,status:"pending",message,requestedByUserId:context.userId});
    await tx.insert(auditEvents).values({id:randomUUID(),businessId:context.businessId,actorUserId:context.userId,action:"subscription.plan_requested",entityType:"subscription_plan_request",entityId:id,metadata:{planCode:plan.code}});
  });
  return {id,status:"pending",planCode:plan.code,planName:plan.name};
}
export async function cancelSubscriptionAtPeriodEnd(db:any,context:any,providerEnv?:Record<string,string|undefined>) {
  requireOwner(context);
  const subscription=await ensureSubscription(db,context.businessId);
  if(subscription.status==="canceled") throw new SubscriptionConflictError("The subscription is already canceled.");
  const pendingMandate = subscription.provider === "razorpay" && Boolean(subscription.providerSubscriptionId) &&
    ["created", "authenticated"].includes(subscription.providerStatus ?? "") && !subscription.currentPeriodEnd;
  if(!subscription.currentPeriodEnd && subscription.status !== "trialing" && !pendingMandate) throw new SubscriptionConflictError("This subscription has no active billing period to cancel.");
  let providerStatus = subscription.providerStatus;
  if (subscription.provider === "razorpay" && subscription.providerSubscriptionId) {
    const cycleEnd = subscription.status === "active" && Boolean(subscription.currentPeriodEnd && subscription.currentPeriodEnd > new Date());
    const result = await cancelRazorpaySubscription(subscription.providerSubscriptionId, cycleEnd, providerEnv);
    providerStatus = result.status ?? providerStatus;
  }
  const cancelAtPeriodEnd = !pendingMandate;
  await db.transaction(async(tx:any)=>{
    await tx.update(businessSubscriptions).set({cancelAtPeriodEnd,providerStatus,updatedAt:new Date()}).where(eq(businessSubscriptions.id,subscription.id));
    await tx.insert(auditEvents).values({id:randomUUID(),businessId:context.businessId,actorUserId:context.userId,action:"subscription.cancel_scheduled",entityType:"business_subscription",entityId:subscription.id,metadata:{effectiveAt:subscription.currentPeriodEnd?.toISOString() ?? "immediate",pendingMandate}});
  });
  return {cancelAtPeriodEnd,effectiveAt:subscription.currentPeriodEnd ?? null};
}
export async function reactivateSubscription(db:any,context:any) {
  requireOwner(context);
  const subscription=await ensureSubscription(db,context.businessId);
  if(subscription.status==="canceled") throw new SubscriptionConflictError("A canceled subscription must be reactivated by the billing team.");
  if(!subscription.cancelAtPeriodEnd) throw new SubscriptionConflictError("No scheduled cancellation is pending.");
  if(subscription.provider === "razorpay" && subscription.providerSubscriptionId) {
    throw new SubscriptionConflictError("The Razorpay mandate cancellation has already been scheduled and cannot be reversed. Start a new subscription after the current access period ends.");
  }
  await db.transaction(async(tx:any)=>{
    await tx.update(businessSubscriptions).set({cancelAtPeriodEnd:false,updatedAt:new Date()}).where(eq(businessSubscriptions.id,subscription.id));
    await tx.insert(auditEvents).values({id:randomUUID(),businessId:context.businessId,actorUserId:context.userId,action:"subscription.cancellation_reversed",entityType:"business_subscription",entityId:subscription.id,metadata:{}});
  });
  return {cancelAtPeriodEnd:false};
}
export async function assertPlanCapacity(
  db:any,
  businessId:string,
  resource:"stores"|"users"|"products",
  additional=1,
  options: { now?: Date; promoEnabled?: string } = {}
) {
  const now = options.now ?? new Date();
  const promoActive = isNewYearPromoActive(now, options.promoEnabled);
  let plan: any;
  if (promoActive) {
    [plan] = await db.select().from(saasPlans).where(eq(saasPlans.code,"scale")).limit(1);
    if (!plan) throw new SubscriptionConflictError("The Scale promo entitlement is not configured.");
  } else {
    const subscription=await ensureSubscription(db,businessId);
    if(!subscription || !["active","trialing"].includes(subscription.status) && !(subscription.status === "past_due" && subscription.gracePeriodEndsAt && subscription.gracePeriodEndsAt > now)) throw new SubscriptionConflictError("The business subscription is not active. Contact billing support to restore access.");
    [plan]=await db.select().from(saasPlans).where(eq(saasPlans.id,subscription.planId)).limit(1);
  }
  if (!plan) throw new SubscriptionConflictError("The effective subscription plan is unavailable.");
  const limit=resource==="stores"?plan.maxStores:resource==="users"?plan.maxUsers:plan.maxProducts;
  if(limit===null || limit===undefined) return;
  const table=resource==="stores"?stores:resource==="users"?memberships:products;
  const filter=resource==="stores"?and(eq(stores.businessId,businessId),eq(stores.isActive,true)):
    resource==="users"?and(eq(memberships.businessId,businessId),sql`${memberships.status} IN ('active','invited')`):
    and(eq(products.businessId,businessId),eq(products.isActive,true));
  const [row]=await db.select({count:sql<number>`count(*)`}).from(table).where(filter);
  if(Number(row.count)+additional>limit) throw new SubscriptionConflictError(`The ${resource} limit for the ${plan.name} plan (${limit}) has been reached. Upgrade the plan to add more.`);
}
