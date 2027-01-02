import { createClient } from "@libsql/client/web";

import { listInventoryCounts, getInventoryCount } from "./modules/inventory/inventory-count.service.js";
import { listSales, getSale } from "./modules/sales/sales.service.js";
import { listSaleReturns } from "./modules/sales/sales-return.service.js";
import { listSuppliers, listGoodsReceipts, getGoodsReceipt } from "./modules/purchasing/purchasing.service.js";
import { listPurchaseOrders } from "./modules/purchasing/purchase-orders.service.js";
import { getCurrentStoreDay, getStoreOperatingSchedule } from "./modules/operations/store-day.service.js";
import { listExpenses } from "./modules/finance/expense.service.js";
import { listCustomers, getCustomer } from "./modules/customers/customer.service.js";
import { listTeamMembers } from "./modules/team/team.service.js";
import { listSubscriptionPlans, getSubscriptionOverview, listSubscriptionInvoices } from "./modules/saas/subscription.service.js";
import { getSetupReadiness } from "./modules/setup/setup.service.js";
import { listSupplierInvoices } from "./modules/purchasing/supplier-payables.service.js";
import { listLedgerAccounts, listJournalEntries, getTrialBalance, getProfitAndLoss, getBalanceSheet, getGeneralLedger } from "./modules/finance/accounting.service.js";
import { listHardwareDevices, listIntegrationConnections } from "./modules/integrations/integrations.service.js";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { Hono, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import { schema, businessSubscriptions } from "./db/schema.js";
import {
  BusinessAccessDeniedError,
  BusinessProvisioningError,
  listAccessibleStores,
  listBusinessStores,
  listBusinessesForUser,
  resolveBusinessContext,
  syncSupabaseIdentity
} from "./modules/business/business.service.js";
import type { VerifiedIdentity } from "./modules/auth/supabase-auth.js";
import {
  CatalogueValidationError,
  getInventoryBalances,
  listInventoryMovements,
  listProductCategories,
  listProducts
} from "./modules/inventory/inventory.service.js";
import { listLowStockProducts } from "./modules/inventory/inventory-reorder.service.js";
import { getBusinessIntelligence, getDailySummary, ReportValidationError } from "./modules/reports/reports.service.js";
import { SubscriptionConflictError } from "./modules/saas/subscription.service.js";
import { getNewYearPromoState, isNewYearPromoActive } from "./modules/saas/new-year-promo.js";
import { createSale, SaleConflictError, SaleValidationError } from "./modules/sales/sales.service.js";
import { recordInventoryMovement, InventoryConflictError, InsufficientStockError } from "./modules/inventory/inventory.service.js";
import { receiveGoods, PurchaseConflictError, PurchaseValidationError } from "./modules/purchasing/purchasing.service.js";
import { createPurchaseOrder, approvePurchaseOrder, cancelPurchaseOrder, PurchaseOrderConflictError, PurchaseOrderValidationError } from "./modules/purchasing/purchase-orders.service.js";
import { createJournalEntry, reverseJournalEntry, AccountingConflictError, AccountingValidationError } from "./modules/finance/accounting.service.js";
import {
  createBusinessWorkspace, createStore, updateStore, StoreManagementValidationError, StoreManagementConflictError,
  type StoreInput
} from "./modules/business/business.service.js";
import {
  createProduct, updateProduct, createProductCategory, updateProductCategory, importProducts, importProductsWithOpeningStock,
  findProductByBarcode
} from "./modules/inventory/inventory.service.js";
import { setInventoryReorderLevel, InventoryReorderValidationError } from "./modules/inventory/inventory-reorder.service.js";
import { transferInventory, InventoryTransferValidationError } from "./modules/inventory/inventory-transfer.service.js";
import {
  startInventoryCount, recordInventoryCountItem, completeInventoryCount,
  InventoryCountValidationError, InventoryCountConflictError
} from "./modules/inventory/inventory-count.service.js";
import { createSupplier } from "./modules/purchasing/purchasing.service.js";
import {
  createSaleReturn, createSaleVoid, SaleReturnConflictError, SaleReturnValidationError
} from "./modules/sales/sales-return.service.js";
import {
  openStoreDay, closeStoreDay, recordCashAdjustment, setStoreOperatingSchedule,
  StoreDayConflictError, StoreDayNotOpenError, StoreDayValidationError, InsufficientCashDrawerBalanceError
} from "./modules/operations/store-day.service.js";
import { createExpense, ExpenseConflictError, ExpenseValidationError } from "./modules/finance/expense.service.js";
import { createCustomer, updateCustomer, CustomerConflictError, CustomerValidationError } from "./modules/customers/customer.service.js";
import { runBusinessAgents, AgentValidationError } from "./modules/ai/agent.service.js";
import {
  addTeamMember, inviteTeamMember, updateTeamMember, removeTeamMember, setTeamMemberStatus,
  TeamConflictError, TeamValidationError
} from "./modules/team/team.service.js";
import { assertPlanCapacity, startSubscriptionTrial, requestSubscriptionPlan, cancelSubscriptionAtPeriodEnd, reactivateSubscription, SubscriptionValidationError } from "./modules/saas/subscription.service.js";
import { updateBusinessProfile, saveSetupStep, SetupValidationError } from "./modules/setup/setup.service.js";
import {
  createSupplierInvoice, recordSupplierInvoicePayment, SupplierPayableConflictError, SupplierPayableValidationError
} from "./modules/purchasing/supplier-payables.service.js";
import {
  registerHardwareDevice, updateHardwareDevice, recordHardwareHeartbeat,
  createIntegrationConnection, updateIntegrationConnection,
  IntegrationConflictError, IntegrationValidationError
} from "./modules/integrations/integrations.service.js";
import { createRazorpaySubscription, processRazorpayWebhook, verifyRazorpayWebhookSignature, BillingValidationError, BillingConflictError } from "./modules/saas/razorpay.service.js";
import { Buffer } from "node:buffer";

export type WorkerBindings = {
  TURSO_DATABASE_URL: string;
  TURSO_AUTH_TOKEN: string;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  NEW_YEAR_PROMO_ENABLED?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_MODE?: "test" | "live";
  RAZORPAY_PLAN_STARTER?: string;
  RAZORPAY_PLAN_GROWTH?: string;
  RAZORPAY_PLAN_SCALE?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  RAZORPAY_WEBHOOK_TEST_MODE?: string;
  WEB_ORIGINS: string;
  APP_ENV?: string;
  RATE_LIMIT_MODE?: "cloudflare" | "mock" | "off";
  RATE_LIMIT_REQUESTS?: string;
  RATE_LIMIT_WINDOW_SECONDS?: string;
  API_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
};

type WorkerDatabase = {
  db: any;
};

type WorkerVariables = {
  identity: VerifiedIdentity;
  requestId: string;
  businessContext: any;
};

type AppEnv = { Bindings: WorkerBindings; Variables: WorkerVariables };

const databaseCache = new WeakMap<object, WorkerDatabase>();

function getDatabase(env: WorkerBindings): WorkerDatabase {
  const cacheKey = env as object;
  const cached = databaseCache.get(cacheKey);
  if (cached) return cached;

  if (!env.TURSO_DATABASE_URL?.trim() || !env.TURSO_AUTH_TOKEN?.trim()) {
    throw new Error("Turso Worker bindings are not configured.");
  }

  // Cloudflare Workers must use the fetch-compatible libSQL entrypoint.
  // The Node default @libsql/client entrypoint is not supported in workerd.
  const client = createClient({
    url: env.TURSO_DATABASE_URL.trim(),
    authToken: env.TURSO_AUTH_TOKEN.trim()
  });
  const database = { db: drizzle(client, { schema }) };
  databaseCache.set(cacheKey, database);
  return database;
}

function getAllowedOrigins(env: WorkerBindings): string[] {
  return (env.WEB_ORIGINS || "http://localhost:3000")
    .split(",").map((origin) => origin.trim()).filter(Boolean);
}

async function verifyAccessToken(env: WorkerBindings, token: string): Promise<VerifiedIdentity | null> {
  if (!env.SUPABASE_URL?.trim() || !env.SUPABASE_ANON_KEY?.trim()) {
    throw new Error("Supabase Auth Worker bindings are not configured.");
  }
  const supabase = createSupabaseClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  const { data, error } = await supabase.auth.getUser(token);
  const user = data.user;
  const userId = user?.id;
  const email = user?.email;
  if (error || typeof userId !== "string" || typeof email !== "string") return null;

  const verifiedAt = user?.email_confirmed_at ?? user?.confirmed_at ?? null;
  const metadata = user?.user_metadata;
  return {
    id: userId,
    email,
    displayName:
      (typeof metadata?.full_name === "string" && metadata.full_name) ||
      (typeof metadata?.name === "string" && metadata.name) ||
      email,
    emailVerifiedAt: verifiedAt ? new Date(verifiedAt) : null
  };
}

function readBearerToken(value?: string): string | null {
  if (!value) return null;
  return /^Bearer\s+(.+)$/i.exec(value.trim())?.[1] ?? null;
}

function sendDomainError(error: unknown, requestId: string): Response {
  if (error instanceof BusinessAccessDeniedError) {
    return Response.json({ error: error.message }, { status: 403 });
  }
  if (error instanceof SaleConflictError || error instanceof InventoryConflictError ||
      error instanceof PurchaseConflictError || error instanceof PurchaseOrderConflictError ||
      error instanceof AccountingConflictError) {
    return Response.json({ error: error.message }, { status: 409 });
  }
  if (error instanceof SaleValidationError || error instanceof PurchaseValidationError ||
      error instanceof PurchaseOrderValidationError || error instanceof AccountingValidationError ||
      error instanceof InsufficientStockError) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  if (error instanceof SubscriptionConflictError) {
    return Response.json({ error: error.message }, { status: 409 });
  }
  if (error instanceof CatalogueValidationError || error instanceof ReportValidationError ||
      error instanceof InventoryReorderValidationError ||
      error instanceof SubscriptionValidationError || error instanceof BusinessProvisioningError || error instanceof StoreManagementValidationError ||
      error instanceof InventoryTransferValidationError || error instanceof InventoryCountValidationError ||
      error instanceof SaleReturnValidationError || error instanceof StoreDayValidationError ||
      error instanceof ExpenseValidationError || error instanceof CustomerValidationError ||
      error instanceof AgentValidationError || error instanceof TeamValidationError ||
      error instanceof SetupValidationError || error instanceof SupplierPayableValidationError ||
      error instanceof IntegrationValidationError || error instanceof BillingValidationError) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  if (error instanceof StoreManagementConflictError || error instanceof InventoryCountConflictError ||
      error instanceof SaleReturnConflictError || error instanceof StoreDayConflictError ||
      error instanceof ExpenseConflictError || error instanceof CustomerConflictError ||
      error instanceof TeamConflictError || error instanceof SupplierPayableConflictError ||
      error instanceof IntegrationConflictError || error instanceof BillingConflictError) {
    return Response.json({ error: error.message }, { status: 409 });
  }
  if (error instanceof StoreDayNotOpenError || error instanceof InsufficientCashDrawerBalanceError) {
    return Response.json({ error: error.message }, { status: 409 });
  }
  console.error("Worker request failed", {
    requestId,
    errorName: error instanceof Error ? error.name : "UnknownError"
  });
  return Response.json(
    { error: "The requested operation is temporarily unavailable." },
    { status: 503 }
  );
}

async function resolveContext(
  env: WorkerBindings,
  identity: VerifiedIdentity,
  businessId: string | undefined,
  storeId: string | undefined,
  options: { requireStore?: boolean; enforceSubscription?: boolean } = {}
) {
  if (!businessId) throw new CatalogueValidationError("The X-Business-Id header is required.");
  if (options.requireStore && !storeId) {
    throw new CatalogueValidationError("The X-Store-Id header is required for this operation.");
  }

  const database = getDatabase(env);
  // This is the existing first-login / invitation-acceptance synchronisation.
  // It may update the local user profile and accept pending invitations.
  await syncSupabaseIdentity(database.db, identity);
  const context = await resolveBusinessContext(database.db, {
    userId: identity.id, businessId, storeId
  });

  if (options.enforceSubscription) {
    const [subscription] = await database.db.select().from(businessSubscriptions)
      .where(eq(businessSubscriptions.businessId, businessId)).limit(1);
    const now = new Date();
    if (isNewYearPromoActive(now, env.NEW_YEAR_PROMO_ENABLED)) return context;
    if (subscription?.status === "trialing" && subscription.trialEndsAt && subscription.trialEndsAt <= now) {
      const hasMandate = subscription.provider === "razorpay" && Boolean(subscription.providerSubscriptionId) &&
        ["authenticated", "active", "pending", "halted"].includes(subscription.providerStatus ?? "");
      await database.db.update(businessSubscriptions).set({
        ...(hasMandate ? {} : { planId: "plan_starter" }),
        status: hasMandate ? "past_due" : "expired",
        currentPeriodStart: hasMandate ? subscription.currentPeriodStart : null,
        currentPeriodEnd: hasMandate ? subscription.trialEndsAt : null,
        gracePeriodEndsAt: hasMandate ? new Date(now.getTime() + 3 * 86400000) : null,
        cancelAtPeriodEnd: false, updatedAt: now
      }).where(eq(businessSubscriptions.id, subscription.id));
      if (!hasMandate) {
        throw new SubscriptionConflictError("The Growth trial has ended. Activate a paid plan to continue using business operations.");
      }
    }
    if (subscription?.status === "past_due" && subscription.gracePeriodEndsAt && subscription.gracePeriodEndsAt <= now) {
      await database.db.update(businessSubscriptions).set({
        status: "expired", gracePeriodEndsAt: null, updatedAt: now
      }).where(eq(businessSubscriptions.id, subscription.id));
      throw new SubscriptionConflictError("The payment grace period has ended. Update your payment mandate to restore business operations.");
    }
    if (subscription?.status === "active" && subscription.cancelAtPeriodEnd &&
        subscription.currentPeriodEnd && subscription.currentPeriodEnd <= now) {
      await database.db.update(businessSubscriptions).set({
        status: "canceled", canceledAt: now, updatedAt: now
      }).where(eq(businessSubscriptions.id, subscription.id));
      throw new SubscriptionConflictError("The subscription has ended. Activate a paid plan to continue using business operations.");
    }
    if (!subscription || (!["active", "trialing"].includes(subscription.status) &&
        !(subscription.status === "past_due" && subscription.gracePeriodEndsAt && subscription.gracePeriodEndsAt > now))) {
      throw new SubscriptionConflictError("An active subscription is required. Start the Growth trial or request paid plan activation.");
    }
  }
  return context;
}

function businessContextMiddleware(
  options: { requireStore?: boolean; enforceSubscription?: boolean } = {}
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    try {
      const context = await resolveContext(
        c.env, c.get("identity"), c.req.header("x-business-id"), c.req.header("x-store-id"), options
      );
      c.set("businessContext", context);
      await next();
    } catch (error) {
      return sendDomainError(error, c.get("requestId") as string);
    }
  };
}

export const app = new Hono<AppEnv>();

app.use("*", cors({
  origin: (origin, c) => getAllowedOrigins(c.env).includes(origin) ? origin : undefined,
  allowMethods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowHeaders: ["Authorization", "Content-Type", "x-business-id", "x-store-id", "x-device-token"],
  exposeHeaders: ["X-Request-Id"],
  maxAge: 600
}));

const mockRateBuckets = new Map<string, { count: number; resetAt: number }>();

async function rateLimitMiddleware(c: any, next: () => Promise<void>) {
  if (c.req.path === "/health" || c.req.path === "/ready") return next();
  const mode = c.env.RATE_LIMIT_MODE ?? (c.env.APP_ENV === "production" ? "cloudflare" : "mock");
  if (mode === "off") {
    if (c.env.APP_ENV === "production") return c.json({ error: "Rate limiting cannot be disabled in production." }, 503);
    return next();
  }
  const ip = c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  // Hash a bearer token when present so authenticated stores sharing one NAT do not share a bucket.
  // Anonymous traffic falls back to source IP as a coarse abuse-control key.
  const routeGroup = c.req.path.startsWith("/sales") ? "pos" :
    c.req.path.startsWith("/inventory") ? "inventory" :
    c.req.path.startsWith("/purchasing") ? "purchasing" :
    c.req.path.startsWith("/accounting") ? "accounting" : "api";
  const actor = c.req.header("authorization") ?? ip;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${actor}:${routeGroup}`));
  const key = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  const limit = Math.max(1, Number(c.env.RATE_LIMIT_REQUESTS ?? 120));
  const windowSeconds = Math.max(10, Number(c.env.RATE_LIMIT_WINDOW_SECONDS ?? 60));
  let allowed = true;
  if (mode === "cloudflare") {
    if (!c.env.API_LIMITER) return c.json({ error: "Cloudflare rate-limit binding is not configured." }, 503);
    try {
      allowed = (await c.env.API_LIMITER.limit({ key })).success;
    } catch {
      return c.json({ error: "Rate-limit service is temporarily unavailable." }, 503);
    }
  } else if (mode === "mock") {
    if (c.env.APP_ENV === "production") return c.json({ error: "Mock rate limiting is forbidden in production." }, 503);
    const now = Date.now();
    const current = mockRateBuckets.get(key);
    if (!current || current.resetAt <= now) {
      mockRateBuckets.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    } else {
      current.count += 1;
      allowed = current.count <= limit;
    }
  } else {
    return c.json({ error: "Unknown rate-limit mode." }, 503);
  }
  if (!allowed) return c.json({ error: "Rate limit exceeded. Retry later." }, 429);
  await next();
}

app.use("*", rateLimitMiddleware);

app.use("*", async (c, next) => {
  const requestId = crypto.randomUUID();
  c.set("requestId", requestId);
  c.header("X-Request-Id", requestId);
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.header("X-Permitted-Cross-Domain-Policies", "none");
  c.header("X-DNS-Prefetch-Control", "off");
  c.header("Cross-Origin-Resource-Policy", "same-site");
  if (c.env.APP_ENV === "production") {
    c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  await next();
});

app.use("*", async (c, next) => {
  if (c.req.path === "/health" || c.req.path === "/ready" || c.req.path === "/promo-status" || c.req.path === "/webhooks/razorpay" || (c.req.path.startsWith("/integrations/hardware/devices/") && c.req.path.endsWith("/heartbeat"))) return next();

  const token = readBearerToken(c.req.header("authorization"));
  if (!token) return c.json({ error: "A bearer access token is required." }, 401);

  let identity: VerifiedIdentity | null;
  try {
    identity = await verifyAccessToken(c.env, token);
  } catch {
    return c.json({ error: "Authentication is temporarily unavailable." }, 503);
  }
  if (!identity) return c.json({ error: "The access token is invalid or expired." }, 401);
  if (!identity.emailVerifiedAt) {
    return c.json({ error: "Verify your email address before using business features." }, 403);
  }
  c.set("identity", identity);
  await next();
});

app.use("*", async (c, next) => {
  const path = c.req.path;
  const businessId = c.req.header("x-business-id");
  if (!businessId || path === "/business-context" || path === "/business-profile" ||
      path === "/businesses" || path.startsWith("/auth/") || path.startsWith("/webhooks/") ||
      path.startsWith("/saas/") || path.startsWith("/setup/")) return next();
  try {
    const context = await resolveContext(
      c.env, c.get("identity"), businessId, c.req.header("x-store-id"),
      { enforceSubscription: true }
    );
    c.set("businessContext", context);
    await next();
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

app.use("/business-context", businessContextMiddleware());
app.use("/products", businessContextMiddleware({ enforceSubscription: true }));
app.use("/product-categories", businessContextMiddleware({ enforceSubscription: true }));
app.use("/inventory/balances", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));
app.use("/inventory/low-stock", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));
app.use("/inventory/movements", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));
app.use("/reports/business-intelligence", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));
app.use("/reports/daily-summary", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));

app.get("/promo-status", (c) => c.json(getNewYearPromoState(new Date(), c.env.NEW_YEAR_PROMO_ENABLED)));

app.get("/health", (c) => c.json({
  status: "ok", service: "kinbu-api-worker", version: "0.1.0"
}));

app.get("/ready", async (c) => {
  try {
    await getDatabase(c.env).db.run(sql`SELECT 1`);
    return c.json({ status: "ready", database: "reachable" });
  } catch {
    return c.json({ status: "not_ready", database: "unavailable" }, 503);
  }
});

app.get("/auth/me", async (c) => {
  try {
    const profile = await syncSupabaseIdentity(getDatabase(c.env).db, c.get("identity"));
    return c.json({ user: profile });
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

app.get("/businesses", async (c) => {
  try {
    const identity = c.get("identity");
    const db = getDatabase(c.env).db;
    await syncSupabaseIdentity(db, identity);
    return c.json({ businesses: await listBusinessesForUser(db, identity.id) });
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

app.get("/businesses/:businessId/stores", async (c) => {
  try {
    const identity = c.get("identity");
    const db = getDatabase(c.env).db;
    await syncSupabaseIdentity(db, identity);
    return c.json({
      stores: await listAccessibleStores(db, {
        userId: identity.id, businessId: c.req.param("businessId")
      })
    });
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

app.get("/businesses/:businessId/stores/manage", async (c) => {
  try {
    const context = await resolveContext(
      c.env, c.get("identity"), c.req.header("x-business-id"), c.req.header("x-store-id"),
      { enforceSubscription: true }
    );
    if (context.businessId !== c.req.param("businessId")) {
      throw new BusinessAccessDeniedError();
    }
    const stores = await listBusinessStores(
      getDatabase(c.env).db, context, c.req.query("includeInactive") === "true"
    );
    return c.json({ stores });
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

app.get("/business-context", async (c) => {
  try {
    return c.json({ context: c.get("businessContext") });
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

app.get("/products", async (c) => {
  try {
    const context = c.get("businessContext");
    const limitValue = c.req.query("limit");
    const limit = limitValue === undefined ? undefined : Number(limitValue);
    const products = await listProducts(getDatabase(c.env).db, context, c.req.query("q") ?? "", limit, {
      includeInactive: c.req.query("includeInactive") === "true",
      categoryId: c.req.query("categoryId")
    });
    return c.json({ products });
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

app.get("/product-categories", async (c) => {
  try {
    const context = c.get("businessContext");
    const categories = await listProductCategories(
      getDatabase(c.env).db, context, c.req.query("includeInactive") === "true"
    );
    return c.json({ categories });
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

app.get("/inventory/balances", async (c) => {
  try {
    const context = c.get("businessContext");
    const balances = await getInventoryBalances(getDatabase(c.env).db, context, c.req.query("productId"));
    return c.json({ balances });
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

app.get("/inventory/low-stock", async (c) => {
  try {
    const context = c.get("businessContext");
    return c.json({ products: await listLowStockProducts(getDatabase(c.env).db, context) });
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

app.get("/inventory/movements", async (c) => {
  try {
    const context = c.get("businessContext");
    return c.json({ movements: await listInventoryMovements(getDatabase(c.env).db, context) });
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

app.get("/reports/business-intelligence", async (c) => {
  try {
    const context = c.get("businessContext");
    const from = c.req.query("from");
    const to = c.req.query("to");
    if (!from || !to) {
      return c.json({ error: "The from and to query parameters are required." }, 400);
    }
    const report = await getBusinessIntelligence(getDatabase(c.env).db, context, {
      from, to,
      scope: c.req.query("scope") as "current_store" | "accessible_stores" | undefined
    });
    return c.json({ report });
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

app.get("/reports/daily-summary", async (c) => {
  try {
    const context = c.get("businessContext");
    const summary = await getDailySummary(getDatabase(c.env).db, context, c.req.query("date"));
    return c.json({ summary });
  } catch (error) {
    return sendDomainError(error, c.get("requestId") as string);
  }
});

// Phase 2 Batch A: transactional writes reuse the existing domain services.
app.use("/sales", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));

app.use("/purchasing/*", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));
app.use("/accounting/*", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

app.post("/sales", async (c) => {
  try {
    const body = await c.req.json();
    if (!isRecord(body) || typeof body.idempotencyKey !== "string" ||
        !Array.isArray(body.items) || !Array.isArray(body.payments)) {
      return c.json({ error: "A valid sale payload is required." }, 400);
    }
    const result = await createSale(getDatabase(c.env).db, c.get("businessContext"), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

app.post("/inventory/movements", async (c) => {
  try {
    const body = await c.req.json();
    if (!isRecord(body) || typeof body.productId !== "string" ||
        typeof body.movementType !== "string" || !Number.isSafeInteger(body.quantityDeltaMicros) ||
        typeof body.idempotencyKey !== "string") {
      return c.json({ error: "A valid inventory movement payload is required." }, 400);
    }
    const result = await recordInventoryMovement(getDatabase(c.env).db, c.get("businessContext"), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

app.post("/purchasing/receipts", async (c) => {
  try {
    const body = await c.req.json();
    if (!isRecord(body) || typeof body.supplierId !== "string" ||
        typeof body.idempotencyKey !== "string" || !Array.isArray(body.items)) {
      return c.json({ error: "A valid goods receipt payload is required." }, 400);
    }
    const result = await receiveGoods(getDatabase(c.env).db, c.get("businessContext"), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

app.post("/purchasing/orders", async (c) => {
  try {
    const body = await c.req.json();
    if (!isRecord(body) || typeof body.supplierId !== "string" ||
        typeof body.idempotencyKey !== "string" || !Array.isArray(body.items)) {
      return c.json({ error: "A valid purchase order payload is required." }, 400);
    }
    const result = await createPurchaseOrder(getDatabase(c.env).db, c.get("businessContext"), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

app.post("/purchasing/orders/:orderId/approve", async (c) => {
  try {
    const order = await approvePurchaseOrder(getDatabase(c.env).db, c.get("businessContext"), c.req.param("orderId"));
    return order ? c.json({ order }) : c.json({ error: "Purchase order not found." }, 404);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

app.post("/purchasing/orders/:orderId/cancel", async (c) => {
  try {
    const order = await cancelPurchaseOrder(getDatabase(c.env).db, c.get("businessContext"), c.req.param("orderId"));
    return order ? c.json({ order }) : c.json({ error: "Purchase order not found." }, 404);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

app.post("/accounting/journals", async (c) => {
  try {
    const body = await c.req.json();
    if (!isRecord(body) || typeof body.description !== "string" ||
        typeof body.idempotencyKey !== "string" || !Array.isArray(body.lines)) {
      return c.json({ error: "A valid journal entry payload is required." }, 400);
    }
    const result = await createJournalEntry(getDatabase(c.env).db, c.get("businessContext"), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

app.post("/accounting/journals/:entryId/reverse", async (c) => {
  try {
    const result = await reverseJournalEntry(getDatabase(c.env).db, c.get("businessContext"), c.req.param("entryId"));
    return result ? c.json(result) : c.json({ error: "Journal entry not found." }, 404);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});


/* Phase 2 Batch B — remaining Fastify write domains.
   All operations delegate to the existing audited domain services. */
async function workerContext(c: any, requireStore = false, enforceSubscription = true) {
  return resolveContext(
    c.env, c.get("identity"), c.req.header("x-business-id"), c.req.header("x-store-id"),
    { requireStore, enforceSubscription }
  );
}
async function readJsonBody(c: any): Promise<any> {
  try { return await c.req.json(); }
  catch { throw new CatalogueValidationError("Request body must be valid JSON."); }
}
function isObjectBody(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function razorpayEnv(env: WorkerBindings): Record<string, string | undefined> {
  return {
    RAZORPAY_MODE: env.RAZORPAY_MODE,
    RAZORPAY_KEY_ID: env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: env.RAZORPAY_KEY_SECRET,
    RAZORPAY_PLAN_STARTER: env.RAZORPAY_PLAN_STARTER,
    RAZORPAY_PLAN_GROWTH: env.RAZORPAY_PLAN_GROWTH,
    RAZORPAY_PLAN_SCALE: env.RAZORPAY_PLAN_SCALE
  };
}

// Workspace onboarding: authenticated but intentionally no pre-existing business context.
app.post("/businesses", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.businessName !== "string" ||
        typeof body.storeName !== "string" || typeof body.storeCode !== "string") {
      return c.json({ error: "Business name, first store name and store code are required." }, 400);
    }
    const db = getDatabase(c.env).db;
    const identity = c.get("identity");
    await syncSupabaseIdentity(db, identity);
    const workspace = await createBusinessWorkspace(db, {
      ownerUserId: identity.id, businessName: body.businessName, storeName: body.storeName,
      storeCode: body.storeCode, currencyCode: body.currencyCode, timeZone: body.timeZone,\n      referralCode: typeof body.referral_code === "string" ? body.referral_code : null
    });
    return c.json(workspace, 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

// Catalogue and category mutations.
app.post("/products", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.sku !== "string" || typeof body.name !== "string" ||
        typeof body.baseUnit !== "string" || !Number.isSafeInteger(body.sellingPriceMinor) || body.sellingPriceMinor < 0) {
      return c.json({ error: "A valid product payload with integer paise prices is required." }, 400);
    }
    const context = c.get("businessContext");
    await assertPlanCapacity(getDatabase(c.env).db, context.businessId, "products", 1, { now: new Date(), promoEnabled: c.env.NEW_YEAR_PROMO_ENABLED });
    const product = await createProduct(getDatabase(c.env).db, context, body as any);
    return c.json({ product }, 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.patch("/products/:productId", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.sku !== "string" || typeof body.name !== "string" ||
        typeof body.baseUnit !== "string" || !Number.isSafeInteger(body.sellingPriceMinor)) {
      return c.json({ error: "A valid product update payload is required." }, 400);
    }
    const product = await updateProduct(getDatabase(c.env).db, c.get("businessContext"), c.req.param("productId"), body as any);
    return c.json({ product });
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/products/import", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || !Array.isArray(body.items) || body.items.length < 1 || body.items.length > 200) {
      return c.json({ error: "Import must contain between 1 and 200 products." }, 400);
    }
    for (const item of body.items) {
      if (!isObjectBody(item) || typeof item.sku !== "string" || typeof item.name !== "string" ||
          typeof item.baseUnit !== "string" || !Number.isSafeInteger(item.sellingPriceMinor) || item.sellingPriceMinor < 0) {
        return c.json({ error: "Every imported product must have valid integer paise prices and required catalogue fields." }, 400);
      }
    }
    const context = c.get("businessContext");
    await assertPlanCapacity(getDatabase(c.env).db, context.businessId, "products", body.items.length, { now: new Date(), promoEnabled: c.env.NEW_YEAR_PROMO_ENABLED });
    return c.json(await importProducts(getDatabase(c.env).db, context, body.items as any));
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/products/import-batch", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || !Array.isArray(body.items) || body.items.length < 1 || body.items.length > 100) {
      return c.json({ error: "Import must contain between 1 and 100 products per batch." }, 400);
    }
    const toMinor = (value: unknown) => {
      const raw = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
      if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) throw new CatalogueValidationError("Prices must be non-negative INR amounts with at most 2 decimal places.");
      const minor = Math.round(Number(raw) * 100);
      if (!Number.isSafeInteger(minor)) throw new CatalogueValidationError("Price exceeds the supported integer-paise range.");
      return minor;
    };
    const toMicros = (value: unknown) => {
      const raw = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "0";
      if (!/^\d+(?:\.\d{1,6})?$/.test(raw)) throw new CatalogueValidationError("Opening stock must be a non-negative quantity with at most 6 decimal places.");
      const micros = Math.round(Number(raw) * 1000000);
      if (!Number.isSafeInteger(micros)) throw new CatalogueValidationError("Opening stock exceeds the supported quantity range.");
      return micros;
    };
    const context = await workerContext(c, true, true);
    const items = body.items.map((raw: any, index: number) => {
      const sourceRow = isObjectBody(raw) && Number.isSafeInteger(raw.sourceRow) ? raw.sourceRow : index + 1;
      try {
        if (!isObjectBody(raw) || typeof raw.name !== "string" || typeof raw.sku !== "string" || typeof raw.unit !== "string") {
          throw new CatalogueValidationError("Each row requires a product name, SKU and unit.");
        }
        const barcode = typeof raw.barcode === "string" && raw.barcode.trim() ? raw.barcode.trim() : null;
        return {
          name: raw.name, sku: raw.sku, baseUnit: raw.unit,
          costPriceMinor: toMinor(raw.cost_price_inr ?? "0"),
          sellingPriceMinor: toMinor(raw.selling_price_inr),
          openingStockMicros: toMicros(raw.opening_stock ?? "0"),
          categoryName: typeof raw.categoryName === "string" && raw.categoryName.trim() ? raw.categoryName.trim() : null,
          categoryId: typeof raw.categoryId === "string" && raw.categoryId ? raw.categoryId : null,
          barcodes: barcode ? [barcode] : [], sourceRow
        };
      } catch (error) {
        return { name: "", sku: "", baseUnit: "each", sellingPriceMinor: 0, costPriceMinor: 0,
          openingStockMicros: 0, sourceRow, _conversionError: error instanceof Error ? error.message : "Invalid CSV row." };
      }
    });
    await assertPlanCapacity(getDatabase(c.env).db, context.businessId, "products", items.length, { now: new Date(), promoEnabled: c.env.NEW_YEAR_PROMO_ENABLED });
    return c.json(await importProductsWithOpeningStock(getDatabase(c.env).db, context, items), 200);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

app.post("/product-categories", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.name !== "string") return c.json({ error: "Category name is required." }, 400);
    return c.json({ category: await createProductCategory(getDatabase(c.env).db, c.get("businessContext"), body as any) }, 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.patch("/product-categories/:categoryId", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || Object.keys(body).length === 0) return c.json({ error: "At least one category field is required." }, 400);
    return c.json({ category: await updateProductCategory(getDatabase(c.env).db, c.get("businessContext"), c.req.param("categoryId"), body as any) });
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

// Inventory planning, transfers and stock counts.
app.put("/inventory/reorder-levels", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.productId !== "string" ||
        !Number.isSafeInteger(body.reorderPointMicros) || body.reorderPointMicros < 0) return c.json({ error: "A valid reorder-level payload is required." }, 400);
    return c.json({ level: await setInventoryReorderLevel(getDatabase(c.env).db, await workerContext(c, true, true), body as any) });
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/inventory/transfers", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.productId !== "string" || typeof body.destinationStoreId !== "string" ||
        typeof body.idempotencyKey !== "string" || !Number.isSafeInteger(body.quantityMicros) || body.quantityMicros <= 0) return c.json({ error: "A valid idempotent inventory transfer is required." }, 400);
    const source = await workerContext(c, true, true);
    const destination = await resolveBusinessContext(getDatabase(c.env).db, {
      userId: c.get("identity").id, businessId: source.businessId, storeId: body.destinationStoreId
    });
    const result = await transferInventory(getDatabase(c.env).db, source, destination, body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/inventory/counts", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body)) return c.json({ error: "A valid stock-count payload is required." }, 400);
    return c.json(await startInventoryCount(getDatabase(c.env).db, await workerContext(c, true, true), body.note ?? null), 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.put("/inventory/counts/:countId/items/:productId", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || !Number.isSafeInteger(body.countedQuantityMicros) || body.countedQuantityMicros < 0) return c.json({ error: "Counted quantity must be a non-negative integer in micros." }, 400);
    const item = await recordInventoryCountItem(getDatabase(c.env).db, await workerContext(c, true, true), c.req.param("countId"), c.req.param("productId"), body.countedQuantityMicros);
    return c.json({ item });
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/inventory/counts/:countId/complete", async (c) => {
  try { return c.json(await completeInventoryCount(getDatabase(c.env).db, await workerContext(c, true, true), c.req.param("countId"))); }
  catch (error) { return sendDomainError(error, c.get("requestId")); }
});

// Suppliers, sales returns and voids.
app.post("/suppliers", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.name !== "string") return c.json({ error: "Supplier name is required." }, 400);
    return c.json({ supplier: await createSupplier(getDatabase(c.env).db, await workerContext(c), body as any) }, 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/sales/:saleId/returns", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.idempotencyKey !== "string" || !Array.isArray(body.items) || !Array.isArray(body.refunds)) return c.json({ error: "A valid idempotent sale-return payload is required." }, 400);
    const result = await createSaleReturn(getDatabase(c.env).db, await workerContext(c, true, true), c.req.param("saleId"), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/sales/:saleId/void", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.idempotencyKey !== "string" || !Array.isArray(body.refunds)) return c.json({ error: "A valid idempotent sale-void payload is required." }, 400);
    const result = await createSaleVoid(getDatabase(c.env).db, await workerContext(c, true, true), c.req.param("saleId"), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

// Store-day operations, cash events and expenses.
app.post("/operations/day/open", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || !Number.isSafeInteger(body.openingCashMinor) || body.openingCashMinor < 0 || typeof body.idempotencyKey !== "string") return c.json({ error: "Opening cash must be integer paise and an idempotency key is required." }, 400);
    const result = await openStoreDay(getDatabase(c.env).db, await workerContext(c, true, true), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/operations/day/close", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || !Number.isSafeInteger(body.closingCashCountedMinor) || body.closingCashCountedMinor < 0 || typeof body.idempotencyKey !== "string") return c.json({ error: "Closing cash must be integer paise and an idempotency key is required." }, 400);
    const result = await closeStoreDay(getDatabase(c.env).db, await workerContext(c, true, true), body as any);
    return c.json(result);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.put("/operations/schedule", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || !Array.isArray(body.days) || body.days.length !== 7) return c.json({ error: "A seven-day operating schedule is required." }, 400);
    const schedule = await setStoreOperatingSchedule(getDatabase(c.env).db, await workerContext(c, true, true), body.days as any);
    return c.json({ schedule });
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/operations/cash-events", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || !Number.isSafeInteger(body.amountMinor) || body.amountMinor <= 0 || typeof body.idempotencyKey !== "string") return c.json({ error: "Cash event amount must be positive integer paise with an idempotency key." }, 400);
    const result = await recordCashAdjustment(getDatabase(c.env).db, await workerContext(c, true, true), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/expenses", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.category !== "string" || typeof body.description !== "string" ||
        !Number.isSafeInteger(body.amountMinor) || body.amountMinor <= 0 || typeof body.idempotencyKey !== "string") return c.json({ error: "Expense requires a positive integer paise amount and idempotency key." }, 400);
    const result = await createExpense(getDatabase(c.env).db, await workerContext(c, true, true), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

// Store management and business profile/onboarding.
app.post("/businesses/:businessId/stores", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.code !== "string" || typeof body.name !== "string") return c.json({ error: "Store code and name are required." }, 400);
    const context = await workerContext(c);
    if (context.businessId !== c.req.param("businessId")) throw new BusinessAccessDeniedError();
    await assertPlanCapacity(getDatabase(c.env).db, context.businessId, "stores", 1, { now: new Date(), promoEnabled: c.env.NEW_YEAR_PROMO_ENABLED });
    return c.json({ store: await createStore(getDatabase(c.env).db, context, body as StoreInput) }, 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.patch("/businesses/:businessId/stores/:storeId", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || Object.keys(body).length === 0) return c.json({ error: "At least one store field is required." }, 400);
    const context = await workerContext(c);
    if (context.businessId !== c.req.param("businessId")) throw new BusinessAccessDeniedError();
    return c.json({ store: await updateStore(getDatabase(c.env).db, context, c.req.param("storeId"), body as any) });
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.put("/business-profile", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || Object.keys(body).length === 0) return c.json({ error: "At least one business profile field is required." }, 400);
    return c.json({ business: await updateBusinessProfile(getDatabase(c.env).db, await workerContext(c, false, false), body as any) });
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.put("/setup/steps/:stepKey", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || !isObjectBody(body.payload)) return c.json({ error: "A setup step payload object is required." }, 400);
    return c.json(await saveSetupStep(getDatabase(c.env).db, await workerContext(c, false, false), c.req.param("stepKey"), body.payload));
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

// Customers.
app.post("/customers", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.name !== "string" || typeof body.idempotencyKey !== "string") return c.json({ error: "Customer name and idempotency key are required." }, 400);
    const result = await createCustomer(getDatabase(c.env).db, await workerContext(c), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.patch("/customers/:customerId", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || Object.keys(body).length === 0) return c.json({ error: "At least one customer field is required." }, 400);
    const customer = await updateCustomer(getDatabase(c.env).db, await workerContext(c), c.req.param("customerId"), body as any);
    return customer ? c.json({ customer }) : c.json({ error: "Customer not found." }, 404);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/ai/agents/run", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.from !== "string" || typeof body.to !== "string") return c.json({ error: "A date range is required." }, 400);
    return c.json({ run: await runBusinessAgents(getDatabase(c.env).db, await workerContext(c, true, true), body as any) });
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

// Staff / RBAC. Supabase invitation requires the separate service-role secret.
app.post("/team/members", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.email !== "string" || typeof body.roleKey !== "string" ||
        !["all_stores", "selected_stores"].includes(body.storeAccessMode)) return c.json({ error: "A valid team membership payload is required." }, 400);
    const context = await workerContext(c);
    await assertPlanCapacity(getDatabase(c.env).db, context.businessId, "users", 1, { now: new Date(), promoEnabled: c.env.NEW_YEAR_PROMO_ENABLED });
    return c.json(await addTeamMember(getDatabase(c.env).db, context, body as any), 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/team/invitations", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.email !== "string" || typeof body.roleKey !== "string" ||
        !["all_stores", "selected_stores"].includes(body.storeAccessMode)) return c.json({ error: "A valid invitation payload is required." }, 400);
    const context = await workerContext(c);
    await assertPlanCapacity(getDatabase(c.env).db, context.businessId, "users", 1, { now: new Date(), promoEnabled: c.env.NEW_YEAR_PROMO_ENABLED });
    if (!c.env.SUPABASE_SERVICE_ROLE_KEY) return c.json({ error: "Supabase invitation service is not configured." }, 503);
    const origin = c.req.header("origin");
    const inviteOrigin = origin && getAllowedOrigins(c.env).includes(origin) ? origin : getAllowedOrigins(c.env)[0];
    const redirectTo = new URL("/auth/callback?next=/continue", inviteOrigin).toString();
    const admin = createSupabaseClient(c.env.SUPABASE_URL, c.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
    const result = await inviteTeamMember(getDatabase(c.env).db, context, body as any,
      async (email) => {
        const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
        if (error || !data.user?.id || !data.user.email) throw error ?? new Error("Supabase did not return the invited user.");
        return { id: data.user.id, email: data.user.email };
      });
    return c.json(result, 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.delete("/team/members/:membershipId", async (c) => {
  try { return c.json(await removeTeamMember(getDatabase(c.env).db, await workerContext(c), c.req.param("membershipId"))); }
  catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.patch("/team/members/:membershipId", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || Object.keys(body).length === 0) return c.json({ error: "At least one team member field is required." }, 400);
    return c.json(await updateTeamMember(getDatabase(c.env).db, await workerContext(c), c.req.param("membershipId"), body as any));
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/team/members/:membershipId/:action", async (c) => {
  try {
    const action = c.req.param("action");
    if (action !== "suspend" && action !== "reactivate") return c.json({ error: "Unsupported team member action." }, 404);
    return c.json(await setTeamMemberStatus(getDatabase(c.env).db, await workerContext(c), c.req.param("membershipId"), action === "suspend" ? "suspended" : "active"));
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

// Subscription and plan lifecycle. Provider checkout uses Worker env bindings.
app.post("/saas/checkout", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || !["starter", "growth", "scale"].includes(body.planCode)) return c.json({ error: "Select a valid subscription plan." }, 400);
    return c.json(await createRazorpaySubscription(getDatabase(c.env).db, await workerContext(c, false, false), body.planCode, razorpayEnv(c.env)), 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/saas/subscription/trial", async (c) => {
  try { return c.json(await startSubscriptionTrial(getDatabase(c.env).db, await workerContext(c, false, false)), 201); }
  catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/saas/plan-requests", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.planCode !== "string") return c.json({ error: "A plan code is required." }, 400);
    return c.json(await requestSubscriptionPlan(getDatabase(c.env).db, await workerContext(c, false, false), body as any), 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/saas/subscription/cancel", async (c) => {
  try { return c.json(await cancelSubscriptionAtPeriodEnd(getDatabase(c.env).db, await workerContext(c, false, false), razorpayEnv(c.env))); }
  catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/saas/subscription/reactivate", async (c) => {
  try { return c.json(await reactivateSubscription(getDatabase(c.env).db, await workerContext(c, false, false))); }
  catch (error) { return sendDomainError(error, c.get("requestId")); }
});

// Supplier payables.
app.post("/supplier-invoices", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.supplierId !== "string" || typeof body.invoiceNumber !== "string" ||
        !Number.isSafeInteger(body.totalMinor) || body.totalMinor <= 0 || typeof body.idempotencyKey !== "string") return c.json({ error: "A valid supplier invoice with integer paise total and idempotency key is required." }, 400);
    const result = await createSupplierInvoice(getDatabase(c.env).db, await workerContext(c, true, true), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/supplier-invoices/:invoiceId/payments", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || !Number.isSafeInteger(body.amountMinor) || body.amountMinor <= 0 ||
        typeof body.paymentMethod !== "string" || typeof body.idempotencyKey !== "string") return c.json({ error: "A valid integer paise payment and idempotency key are required." }, 400);
    const result = await recordSupplierInvoicePayment(getDatabase(c.env).db, await workerContext(c, true, true), c.req.param("invoiceId"), body as any);
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

// Integrations and hardware management. Device heartbeat remains token-authenticated.
app.post("/integrations/hardware/devices", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.deviceType !== "string" || typeof body.name !== "string" || typeof body.connectionMode !== "string") return c.json({ error: "A valid hardware device payload is required." }, 400);
    return c.json(await registerHardwareDevice(getDatabase(c.env).db, await workerContext(c, true, true), body as any), 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.patch("/integrations/hardware/devices/:deviceId", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || !["active", "disabled", "retired"].includes(body.status)) return c.json({ error: "A valid hardware device status is required." }, 400);
    return c.json(await updateHardwareDevice(getDatabase(c.env).db, await workerContext(c, true, true), c.req.param("deviceId"), body as any));
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/integrations/hardware/devices/:deviceId/heartbeat", async (c) => {
  try { return c.json(await recordHardwareHeartbeat(getDatabase(c.env).db, c.req.param("deviceId"), c.req.header("x-device-token") ?? "")); }
  catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.post("/integrations/connections", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || typeof body.providerKey !== "string" || typeof body.category !== "string" || typeof body.displayName !== "string") return c.json({ error: "A valid integration connection payload is required." }, 400);
    return c.json({ connection: await createIntegrationConnection(getDatabase(c.env).db, await workerContext(c), body as any) }, 201);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.patch("/integrations/connections/:connectionId", async (c) => {
  try {
    const body = await readJsonBody(c);
    if (!isObjectBody(body) || !["configuration_required", "disabled"].includes(body.status)) return c.json({ error: "A valid integration connection update is required." }, 400);
    return c.json(await updateIntegrationConnection(getDatabase(c.env).db, await workerContext(c), c.req.param("connectionId"), body as any));
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});

// Razorpay callback: verify the exact raw bytes before parsing JSON. Mock mode verifies
// a test HMAC only and never mutates subscription or payment records.
app.post("/webhooks/razorpay", async (c) => {
  try {
    const rawBytes = await c.req.arrayBuffer();
    if (rawBytes.byteLength === 0) return c.json({ error: "Webhook raw body is required." }, 400);
    const rawBody = Buffer.from(rawBytes);
    const signature = c.req.header("x-razorpay-signature");
    const eventId = c.req.header("x-razorpay-event-id");
    if (c.env.RAZORPAY_WEBHOOK_TEST_MODE === "true") {
      if (c.env.APP_ENV === "production") return c.json({ error: "Webhook test mode is forbidden in production." }, 503);
      const testSecret = c.env.RAZORPAY_WEBHOOK_SECRET;
      if (!testSecret || !signature || !verifyRazorpayWebhookSignature(rawBody, signature, testSecret)) {
        return c.json({ error: "Invalid test webhook signature." }, 400);
      }
      return c.json({ received: true, verified: true, mock: true, eventId: eventId ?? null });
    }
    if (!c.env.RAZORPAY_WEBHOOK_SECRET) return c.json({ error: "Webhook verification secret is not configured." }, 503);
    const result = await processRazorpayWebhook(getDatabase(c.env).db, { rawBody, signature, eventId }, { RAZORPAY_WEBHOOK_SECRET: c.env.RAZORPAY_WEBHOOK_SECRET });
    return c.json(result);
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});


/* Phase 3 — remaining Fastify read handlers. These handlers call the same
   domain services and resolve tenant context on every request. */
app.get("/inventory/counts", async (c) => {
  try { const ctx = await workerContext(c, true, true); const limit = c.req.query("limit"); return c.json({ counts: await listInventoryCounts(getDatabase(c.env).db, ctx, limit === undefined ? undefined : Number(limit)) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/inventory/counts/:countId", async (c) => {
  try { const ctx = await workerContext(c, true, true); const result = await getInventoryCount(getDatabase(c.env).db, ctx, c.req.param("countId")); return result ? c.json(result) : c.json({ error: "Stock count not found." }, 404); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/products/by-barcode/:barcode", async (c) => {
  try { const ctx = c.get("businessContext"); const result = await findProductByBarcode(getDatabase(c.env).db, ctx, c.req.param("barcode")); return result ? c.json({ product: result }) : c.json({ error: "Product not found." }, 404); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/sales", async (c) => {
  try { const ctx = c.get("businessContext"); const limit = c.req.query("limit"); return c.json({ sales: await listSales(getDatabase(c.env).db, ctx, limit === undefined ? undefined : Number(limit)) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/sales/:saleId", async (c) => {
  try { const ctx = c.get("businessContext"); const result = await getSale(getDatabase(c.env).db, ctx, c.req.param("saleId")); return result ? c.json(result) : c.json({ error: "Sale not found." }, 404); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/suppliers", async (c) => {
  try { const ctx = await workerContext(c); const limit = Number(c.req.query("limit") ?? 50), offset = Number(c.req.query("offset") ?? 0); return c.json({ suppliers: await listSuppliers(getDatabase(c.env).db, ctx, limit, offset) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/purchasing/receipts", async (c) => {
  try { const ctx = c.get("businessContext"); const limit = c.req.query("limit"); return c.json({ receipts: await listGoodsReceipts(getDatabase(c.env).db, ctx, limit === undefined ? undefined : Number(limit)) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/purchasing/receipts/:receiptId", async (c) => {
  try { const ctx = c.get("businessContext"); const result = await getGoodsReceipt(getDatabase(c.env).db, ctx, c.req.param("receiptId")); return result ? c.json(result) : c.json({ error: "Goods receipt not found." }, 404); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/sales/:saleId/returns", async (c) => {
  try { const ctx = c.get("businessContext"); return c.json({ returns: await listSaleReturns(getDatabase(c.env).db, ctx, c.req.param("saleId")) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/operations/day/current", async (c) => {
  try { const ctx = await workerContext(c, true, true); return c.json({ currentDay: await getCurrentStoreDay(getDatabase(c.env).db, ctx) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/operations/schedule", async (c) => {
  try { const ctx = await workerContext(c, true, true); return c.json({ schedule: await getStoreOperatingSchedule(getDatabase(c.env).db, ctx) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/expenses", async (c) => {
  try { const ctx = await workerContext(c, true, true); return c.json({ expenses: await listExpenses(getDatabase(c.env).db, ctx) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/customers", async (c) => {
  try { const ctx = await workerContext(c); return c.json({ customers: await listCustomers(getDatabase(c.env).db, ctx) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/customers/:customerId", async (c) => {
  try { const ctx = await workerContext(c); const result = await getCustomer(getDatabase(c.env).db, ctx, c.req.param("customerId")); return result ? c.json(result) : c.json({ error: "Customer not found." }, 404); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/team/members", async (c) => {
  try { const ctx = await workerContext(c); const limit = Number(c.req.query("limit") ?? 50), offset = Number(c.req.query("offset") ?? 0); return c.json({ members: await listTeamMembers(getDatabase(c.env).db, ctx, limit, offset) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/saas/promo", async (c) => {
  try {
    const ctx = await workerContext(c, false, false);
    return c.json({ ...getNewYearPromoState(new Date(), c.env.NEW_YEAR_PROMO_ENABLED), businessId: ctx.businessId });
  } catch (error) { return sendDomainError(error, c.get("requestId")); }
});
app.get("/saas/plans", async (c) => {
  try { const ctx = await workerContext(c, false, false); return c.json({ plans: await listSubscriptionPlans(getDatabase(c.env).db), businessId: ctx.businessId }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/saas/subscription", async (c) => {
  try { const ctx = await workerContext(c, false, false); return c.json(await getSubscriptionOverview(getDatabase(c.env).db, ctx, { promoEnabled: c.env.NEW_YEAR_PROMO_ENABLED })); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/saas/invoices", async (c) => {
  try { const ctx = await workerContext(c, false, false); return c.json({ invoices: await listSubscriptionInvoices(getDatabase(c.env).db, ctx) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/setup/readiness", async (c) => {
  try { const ctx = await workerContext(c, false, false); return c.json(await getSetupReadiness(getDatabase(c.env).db, ctx)); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/supplier-invoices", async (c) => {
  try { const ctx = await workerContext(c, true, true); const limit = Number(c.req.query("limit") ?? 50), offset = Number(c.req.query("offset") ?? 0); return c.json({ invoices: await listSupplierInvoices(getDatabase(c.env).db, ctx, limit, offset) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/purchasing/orders", async (c) => {
  try { const ctx = c.get("businessContext"); const limit = Number(c.req.query("limit") ?? 50), offset = Number(c.req.query("offset") ?? 0); return c.json({ orders: await listPurchaseOrders(getDatabase(c.env).db, ctx, limit, offset) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/accounting/accounts", async (c) => {
  try { const ctx = c.get("businessContext"); return c.json({ accounts: await listLedgerAccounts(getDatabase(c.env).db, ctx) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/accounting/journals", async (c) => {
  try { const ctx = c.get("businessContext"); const limit = c.req.query("limit"); return c.json({ entries: await listJournalEntries(getDatabase(c.env).db, ctx, limit === undefined ? undefined : Number(limit)) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/accounting/reports/trial-balance", async (c) => {
  try { const ctx = c.get("businessContext"); return c.json(await getTrialBalance(getDatabase(c.env).db, ctx, c.req.query("asOf") ?? new Date().toISOString().slice(0,10))); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/accounting/reports/profit-and-loss", async (c) => {
  try { const ctx = c.get("businessContext"); const today = new Date().toISOString().slice(0,10); return c.json(await getProfitAndLoss(getDatabase(c.env).db, ctx, c.req.query("from") ?? `${today.slice(0,4)}-01-01`, c.req.query("to") ?? today)); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/accounting/reports/balance-sheet", async (c) => {
  try { const ctx = c.get("businessContext"); return c.json(await getBalanceSheet(getDatabase(c.env).db, ctx, c.req.query("asOf") ?? new Date().toISOString().slice(0,10))); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/accounting/reports/general-ledger", async (c) => {
  try { const ctx = c.get("businessContext"); const today = new Date().toISOString().slice(0,10); return c.json(await getGeneralLedger(getDatabase(c.env).db, ctx, c.req.query("accountCode") ?? "", c.req.query("from") ?? `${today.slice(0,4)}-01-01`, c.req.query("to") ?? today)); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/integrations/hardware/devices", async (c) => {
  try { const ctx = await workerContext(c, true, true); return c.json({ devices: await listHardwareDevices(getDatabase(c.env).db, ctx) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});
app.get("/integrations/connections", async (c) => {
  try { const ctx = await workerContext(c); return c.json({ connections: await listIntegrationConnections(getDatabase(c.env).db, ctx) }); }
  catch (e) { return sendDomainError(e, c.get("requestId")); }
});

app.all("*", (c) => c.req.method === "GET"
  ? c.json({ error: "Not found." }, 404)
  : c.json({ error: "This endpoint is not enabled in the current Worker migration batch." }, 501));

app.onError((error, c) => sendDomainError(error, c.get("requestId") as string));

export default app;
