import { createClient } from "@libsql/client/web";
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
  createProduct, updateProduct, createProductCategory, updateProductCategory, importProducts,
  setInventoryReorderLevel, findProductByBarcode
} from "./modules/inventory/inventory.service.js";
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
import { assertPlanCapacity, startSubscriptionTrial, requestSubscriptionPlan, cancelSubscriptionAtPeriodEnd, reactivateSubscription } from "./modules/saas/subscription.service.js";
import { updateBusinessProfile, saveSetupStep, SetupValidationError } from "./modules/setup/setup.service.js";
import {
  createSupplierInvoice, recordSupplierInvoicePayment, SupplierPayableConflictError, SupplierPayableValidationError
} from "./modules/purchasing/supplier-payables.service.js";
import {
  registerHardwareDevice, updateHardwareDevice, recordHardwareHeartbeat,
  createIntegrationConnection, updateIntegrationConnection,
  IntegrationConflictError, IntegrationValidationError
} from "./modules/integrations/integrations.service.js";
import { createRazorpaySubscription, processRazorpayWebhook, BillingValidationError, BillingConflictError } from "./modules/saas/razorpay.service.js";
import { Buffer } from "node:buffer";

export type WorkerBindings = {
  TURSO_DATABASE_URL: string;
  TURSO_AUTH_TOKEN: string;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_MODE?: "test" | "live";
  RAZORPAY_PLAN_STARTER?: string;
  RAZORPAY_PLAN_GROWTH?: string;
  RAZORPAY_PLAN_SCALE?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  RAZORPAY_WEBHOOK_TEST_MODE?: string;
  RAZORPAY_WEBHOOK_TEST_SECRET?: string;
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
      error instanceof BusinessProvisioningError || error instanceof StoreManagementValidationError ||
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
  allowHeaders: ["Authorization", "Content-Type", "x-business-id", "x-store-id"],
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
  if (c.req.path === "/health" || c.req.path === "/ready") return next();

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

app.use("/business-context", businessContextMiddleware());
app.use("/products", businessContextMiddleware({ enforceSubscription: true }));
app.use("/product-categories", businessContextMiddleware({ enforceSubscription: true }));
app.use("/inventory/balances", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));
app.use("/inventory/low-stock", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));
app.use("/reports/business-intelligence", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));
app.use("/reports/daily-summary", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));

app.get("/health", (c) => c.json({
  status: "ok", service: "ai-bos-api-worker", phase: "phase-2-batch-a", version: "0.1.0"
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
app.use("/inventory/movements", businessContextMiddleware({ requireStore: true, enforceSubscription: true }));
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

// Sale returns/voids, supplier payables, store-day, expenses, transfers/counts,
// catalogue writes, team/setup, subscription mutation and webhooks remain disabled.
app.all("*", (c) => c.req.method === "GET"
  ? c.json({ error: "Not found." }, 404)
  : c.json({ error: "This endpoint is not enabled in the current Worker migration batch." }, 501));

app.onError((error, c) => sendDomainError(error, c.get("requestId") as string));

export default app;
