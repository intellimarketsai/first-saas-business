import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import {
  auditEvents, businessSubscriptions, saasPlans, subscriptionInvoices,
  subscriptionPayments, subscriptionWebhookEvents
} from "../../db/schema.js";
import { BusinessAccessDeniedError } from "../business/business.service.js";

export class BillingValidationError extends Error {
  constructor(message: string) { super(message); this.name = "BillingValidationError"; }
}
export class BillingConflictError extends Error {
  constructor(message: string) { super(message); this.name = "BillingConflictError"; }
}
function requireBillingOwner(context: any) {
  if (context.roleKey !== "owner" && context.roleKey !== "admin") {
    throw new BusinessAccessDeniedError("Only a business owner or administrator can manage subscription billing.");
  }
}
function requiredEnv(name: string, env: Record<string, string | undefined> = process.env) {
  const value = env[name]?.trim();
  if (!value) throw new BillingConflictError(`${name} is not configured on the API server.`);
  return value;
}
function razorpayCredentials(env: Record<string, string | undefined> = process.env) {
  const mode = env.RAZORPAY_MODE ?? "test";
  if (mode !== "test" && mode !== "live") throw new BillingConflictError("RAZORPAY_MODE must be test or live.");
  const keyId = requiredEnv("RAZORPAY_KEY_ID", env);
  const keySecret = requiredEnv("RAZORPAY_KEY_SECRET", env);
  if (mode === "live" && keyId.startsWith("rzp_test_")) throw new BillingConflictError("Test API keys cannot be used in live mode.");
  if (mode === "test" && !keyId.startsWith("rzp_test_")) throw new BillingConflictError("Live API keys cannot be used in test mode.");
  return { mode, keyId, keySecret };
}
function providerPlanEnv(code: string, env: Record<string, string | undefined> = process.env) {
  const name = code === "starter" ? "RAZORPAY_PLAN_STARTER" : code === "growth" ? "RAZORPAY_PLAN_GROWTH" : "RAZORPAY_PLAN_SCALE";
  const value = requiredEnv(name, env);
  if (!/^plan_[A-Za-z0-9]+$/.test(value)) throw new BillingConflictError(`${name} must contain a valid Razorpay Plan ID.`);
  return value;
}
async function razorpayRequest(path: string, method: "GET" | "POST", body?: Record<string, unknown>, env: Record<string, string | undefined> = process.env) {
  const { keyId, keySecret } = razorpayCredentials(env);
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    method, headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  const payload = await response.json().catch(() => ({})) as Record<string, any>;
  if (!response.ok) {
    const message = typeof payload.error?.description === "string" ? payload.error.description : "Razorpay could not create the subscription.";
    throw new BillingConflictError(message);
  }
  return payload;
}
export async function createRazorpaySubscription(db: any, context: any, planCode: string, env: Record<string, string | undefined> = process.env) {
  requireBillingOwner(context);
  if (!["starter", "growth", "scale"].includes(planCode)) throw new BillingValidationError("Select a valid subscription plan.");
  const { keyId, mode } = razorpayCredentials(env);
  const providerPlanId = providerPlanEnv(planCode, env);
  const [plan] = await db.select().from(saasPlans).where(and(eq(saasPlans.code, planCode), eq(saasPlans.isActive, true))).limit(1);
  if (!plan) throw new BillingValidationError("The selected plan is unavailable.");
  const expectedAmount = plan.billingInterval === "yearly" ? plan.annualPriceMinor : plan.monthlyPriceMinor;
  if (!Number.isSafeInteger(expectedAmount) || expectedAmount <= 0) throw new BillingConflictError("The local plan price is not configured for this billing interval.");
  const providerPlan = await razorpayRequest(`/plans/${providerPlanId}`, "GET", undefined, env);
  const expectedPeriod = plan.billingInterval === "yearly" ? "yearly" : "monthly";
  if (Number(providerPlan.item?.amount) !== expectedAmount ||
      providerPlan.item?.currency !== plan.currencyCode ||
      providerPlan.period !== expectedPeriod ||
      Number(providerPlan.interval) !== 1 ||
      providerPlan.item?.active === false) {
    throw new BillingConflictError("The configured Razorpay Plan does not match the approved local plan price, currency or billing interval.");
  }
  const [subscription] = await db.select().from(businessSubscriptions).where(eq(businessSubscriptions.businessId, context.businessId)).limit(1);
  if (!subscription) throw new BillingConflictError("Create the business workspace before starting billing.");
  if (subscription.providerStatus === "creating" || (subscription.providerSubscriptionId && !["cancelled", "completed", "expired"].includes(subscription.providerStatus ?? ""))) {
    throw new BillingConflictError("A Razorpay subscription is already linked. Finish or cancel that mandate before creating another.");
  }
  if (subscription.status === "active" && subscription.planId === plan.id) {
    throw new BillingConflictError("This plan is already active.");
  }
  if (subscription.status === "active" && subscription.planId !== plan.id) {
    throw new BillingConflictError("Plan changes for an active paid subscription must be handled as a scheduled provider plan change. Contact billing support.");
  }
  if (planCode === "growth" && subscription.status === "trialing" && subscription.planId !== plan.id) {
    throw new BillingConflictError("The current trial is not on the Growth plan.");
  }
  const startAt = planCode === "growth" && subscription.status === "trialing" && subscription.trialEndsAt
    ? Math.floor(subscription.trialEndsAt.getTime() / 1000) : undefined;
  const [reserved] = await db.update(businessSubscriptions).set({
    provider: "razorpay", providerPlanCode: planCode, providerStatus: "creating", updatedAt: new Date()
  }).where(and(
    eq(businessSubscriptions.id, subscription.id),
    or(isNull(businessSubscriptions.providerStatus), inArray(businessSubscriptions.providerStatus, ["cancelled", "completed", "expired"]))
  )).returning({ id: businessSubscriptions.id });
  if (!reserved) throw new BillingConflictError("A subscription checkout is already being created or is already linked to this business.");
  const totalCount = plan.billingInterval === "yearly" ? 10 : 120;
  const expireBy = startAt ? startAt - 1 : Math.floor(Date.now() / 1000) + 86400;
  let provider: Record<string, any>;
  try {
    provider = await razorpayRequest("/subscriptions", "POST", {
    plan_id: providerPlanId,
    total_count: totalCount,
    customer_notify: true,
    expire_by: expireBy,
    ...(startAt ? { start_at: startAt } : {}),
    notes: {
      business_id: context.businessId,
      local_subscription_id: subscription.id,
      plan_code: planCode
    }
    }, env);
  } catch (error) {
    await db.update(businessSubscriptions).set({
      provider: null, providerPlanCode: null, providerStatus: null, updatedAt: new Date()
    }).where(and(eq(businessSubscriptions.id, subscription.id), isNull(businessSubscriptions.providerSubscriptionId)));
    throw error;
  }
  if (!provider.id || typeof provider.id !== "string") {
    await db.update(businessSubscriptions).set({ provider: null, providerPlanCode: null, providerStatus: null, updatedAt: new Date() })
      .where(and(eq(businessSubscriptions.id, subscription.id), isNull(businessSubscriptions.providerSubscriptionId)));
    throw new BillingConflictError("Razorpay did not return a subscription ID.");
  }
  const now = new Date();
  await db.transaction(async (tx: any) => {
    await tx.update(businessSubscriptions).set({
      provider: "razorpay", providerSubscriptionId: provider.id, providerPlanId,
      providerPlanCode: planCode, providerStatus: provider.status ?? "created",
      updatedAt: now
    }).where(eq(businessSubscriptions.id, subscription.id));
    await tx.insert(auditEvents).values({
      id: randomUUID(), businessId: context.businessId, actorUserId: context.userId,
      action: "subscription.razorpay_checkout_created", entityType: "business_subscription",
      entityId: subscription.id, metadata: { planCode, providerSubscriptionId: provider.id, mode }
    });
  });
  return {
    provider: "razorpay", mode, keyId, subscriptionId: provider.id,
    checkoutUrl: typeof provider.short_url === "string" ? provider.short_url : null,
    providerStatus: provider.status ?? "created",
    planCode, startsAt: startAt ? new Date(startAt * 1000).toISOString() : now.toISOString()
  };
}
export async function cancelRazorpaySubscription(subscriptionId: string, cancelAtCycleEnd: boolean, env: Record<string, string | undefined> = process.env) {
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) throw new BillingValidationError("The linked provider subscription ID is invalid.");
  return razorpayRequest(`/subscriptions/${subscriptionId}/cancel`, "POST", { cancel_at_cycle_end: cancelAtCycleEnd }, env);
}
export function verifyRazorpayWebhookSignature(rawBody: Buffer, signature: string, secret: string) {
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  let supplied: Buffer;
  try { supplied = Buffer.from(signature, "hex"); } catch { return false; }
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
function addMonths(date: Date, months: number) {
  const next = new Date(date);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}
export async function processRazorpayWebhook(db: any, input: {
  rawBody: Buffer; signature: string | undefined; eventId: string | undefined;
}, webhookSecretOverride?: string) {
  const secret = webhookSecretOverride?.trim() || requiredEnv("RAZORPAY_WEBHOOK_SECRET");
  if (!input.signature || !verifyRazorpayWebhookSignature(input.rawBody, input.signature, secret)) {
    throw new BillingValidationError("Invalid Razorpay webhook signature.");
  }
  if (!input.eventId || input.eventId.length > 200) throw new BillingValidationError("The Razorpay event ID header is missing or invalid.");
  let event: Record<string, any>;
  try { event = JSON.parse(input.rawBody.toString("utf8")); }
  catch { throw new BillingValidationError("The webhook body is not valid JSON."); }
  if (typeof event.event !== "string" || !event.event.startsWith("subscription.")) {
    throw new BillingValidationError("Unsupported Razorpay webhook event.");
  }
  const subscriptionEntity = event.payload?.subscription?.entity;
  const paymentEntity = event.payload?.payment?.entity;
  const now = new Date();
  return db.transaction(async (tx: any) => {
    const [inserted] = await tx.insert(subscriptionWebhookEvents).values({
      id: randomUUID(), provider: "razorpay", providerEventId: input.eventId!,
      eventType: event.event, payload: event, processingStatus: "received"
    }).onConflictDoNothing().returning({ id: subscriptionWebhookEvents.id });
    if (!inserted) return { received: true, duplicate: true };
    if (subscriptionEntity?.id) {
      const [local] = await tx.select().from(businessSubscriptions)
        .where(and(eq(businessSubscriptions.provider, "razorpay"), eq(businessSubscriptions.providerSubscriptionId, subscriptionEntity.id))).limit(1);
      if (local) {
        if (event.event === "subscription.charged") {
          if (!paymentEntity?.id || !Number.isSafeInteger(paymentEntity.amount) || paymentEntity.amount <= 0) {
            throw new BillingValidationError("A charged subscription event did not include a valid payment amount and ID.");
          }
          const [existingPayment] = await tx.select().from(subscriptionPayments)
            .where(and(eq(subscriptionPayments.provider, "razorpay"), eq(subscriptionPayments.providerPaymentId, paymentEntity.id))).limit(1);
          if (!existingPayment) {
            const [plan] = await tx.select().from(saasPlans).where(eq(saasPlans.code, local.providerPlanCode ?? "starter")).limit(1);
            const periodStart = subscriptionEntity.current_start ? new Date(subscriptionEntity.current_start * 1000) : now;
            let periodEnd = subscriptionEntity.current_end ? new Date(subscriptionEntity.current_end * 1000) : null;
            if (local.providerPlanCode === "starter" && Number(subscriptionEntity.paid_count ?? 1) === 1) periodEnd = addMonths(periodStart, 13);
            if (!periodEnd || periodEnd <= periodStart) periodEnd = addMonths(periodStart, plan?.billingInterval === "yearly" ? 12 : 1);
            const invoiceId = randomUUID();
            const paymentAmount = Number(paymentEntity.amount);
            const currency = typeof paymentEntity.currency === "string" ? paymentEntity.currency : "INR";
            const invoiceNumber = `RZP-${String(paymentEntity.id).slice(-24)}`;
            await tx.insert(subscriptionInvoices).values({
              id: invoiceId, businessId: local.businessId, subscriptionId: local.id,
              invoiceNumber, status: "paid", currencyCode: currency, subtotalMinor: paymentAmount,
              taxMinor: 0, totalMinor: paymentAmount, amountPaidMinor: paymentAmount,
              periodStart, periodEnd, paidAt: now
            });
            await tx.insert(subscriptionPayments).values({
              id: randomUUID(), businessId: local.businessId, invoiceId, provider: "razorpay",
              providerPaymentId: paymentEntity.id, status: "succeeded", amountMinor: paymentAmount,
              currencyCode: currency, idempotencyKey: `razorpay:${input.eventId}`, reference: paymentEntity.id
            });
          }
          const [plan] = await tx.select().from(saasPlans).where(eq(saasPlans.code, local.providerPlanCode ?? "starter")).limit(1);
          const periodStart = subscriptionEntity.current_start ? new Date(subscriptionEntity.current_start * 1000) : now;
          let periodEnd = subscriptionEntity.current_end ? new Date(subscriptionEntity.current_end * 1000) : null;
          if (local.providerPlanCode === "starter" && Number(subscriptionEntity.paid_count ?? 1) === 1) periodEnd = addMonths(periodStart, 13);
          if (!periodEnd || periodEnd <= periodStart) periodEnd = addMonths(periodStart, plan?.billingInterval === "yearly" ? 12 : 1);
          const [targetPlan] = await tx.select().from(saasPlans).where(eq(saasPlans.code, local.providerPlanCode ?? "starter")).limit(1);
          await tx.update(businessSubscriptions).set({
            planId: targetPlan?.id ?? local.planId, status: "active", startsAt: periodStart,
            currentPeriodStart: periodStart, currentPeriodEnd: periodEnd,
            gracePeriodEndsAt: null, cancelAtPeriodEnd: false, canceledAt: null,
            providerStatus: subscriptionEntity.status ?? "active", updatedAt: now
          }).where(eq(businessSubscriptions.id, local.id));
        } else if (event.event === "subscription.halted" || event.event === "subscription.pending") {
          await tx.update(businessSubscriptions).set({
            status: local.status === "trialing" && local.trialEndsAt && local.trialEndsAt > now ? "trialing" : "past_due",
            gracePeriodEndsAt: new Date(now.getTime() + 3 * 86400000),
            providerStatus: subscriptionEntity.status ?? event.event, updatedAt: now
          }).where(eq(businessSubscriptions.id, local.id));
        } else if (event.event === "subscription.paused") {
          await tx.update(businessSubscriptions).set({
            status: "past_due", gracePeriodEndsAt: new Date(now.getTime() + 3 * 86400000),
            providerStatus: "paused", updatedAt: now
          }).where(eq(businessSubscriptions.id, local.id));
        } else if (event.event === "subscription.resumed") {
          await tx.update(businessSubscriptions).set({
            status: "active", gracePeriodEndsAt: null, providerStatus: "active", updatedAt: now
          }).where(eq(businessSubscriptions.id, local.id));
        } else if (event.event === "subscription.cancelled" && local.status === "trialing" && local.trialEndsAt && local.trialEndsAt > now) {
          // A customer may cancel the future-start mandate during the free trial; preserve the already-promised trial access.
          await tx.update(businessSubscriptions).set({
            status: "trialing", providerStatus: "cancelled", cancelAtPeriodEnd: true, updatedAt: now
          }).where(eq(businessSubscriptions.id, local.id));
        } else if ((event.event === "subscription.cancelled" || event.event === "subscription.completed") &&
          local.status === "active" && local.currentPeriodEnd && local.currentPeriodEnd > now) {
          // Provider cancellation stops future renewals; retain already-paid local access through the stored entitlement end date.
          await tx.update(businessSubscriptions).set({
            status: "active", cancelAtPeriodEnd: true,
            providerStatus: subscriptionEntity.status ?? event.event, updatedAt: now
          }).where(eq(businessSubscriptions.id, local.id));
        } else if (event.event === "subscription.cancelled" || event.event === "subscription.completed" || event.event === "subscription.expired") {
          await tx.update(businessSubscriptions).set({
            status: "canceled", canceledAt: now, cancelAtPeriodEnd: false,
            providerStatus: subscriptionEntity.status ?? event.event, updatedAt: now
          }).where(eq(businessSubscriptions.id, local.id));
        } else {
          if (local.providerStatus !== "cancelled" && local.status !== "canceled") {
            await tx.update(businessSubscriptions).set({
              providerStatus: subscriptionEntity.status ?? event.event, updatedAt: now
            }).where(eq(businessSubscriptions.id, local.id));
          }
        }
        await tx.insert(auditEvents).values({
          id: randomUUID(), businessId: local.businessId, actorUserId: null,
          action: `subscription.razorpay_${event.event.replaceAll(".", "_")}`,
          entityType: "business_subscription", entityId: local.id,
          metadata: { providerEventId: input.eventId, paymentId: paymentEntity?.id ?? null }
        });
      }
    }
    await tx.update(subscriptionWebhookEvents).set({ processingStatus: "processed", processedAt: now })
      .where(eq(subscriptionWebhookEvents.providerEventId, input.eventId!));
    return { received: true, duplicate: false, event: event.event };
  });
}
