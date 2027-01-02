import { eq, sql } from "drizzle-orm";
import {
  IntegrationConflictError, IntegrationValidationError, createIntegrationConnection,
  listIntegrationConnections, updateIntegrationConnection, registerHardwareDevice,
  listHardwareDevices, updateHardwareDevice, recordHardwareHeartbeat
} from "./modules/integrations/integrations.service.js";

import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import { createRequestRateLimiter } from "./security.js";
import { createDatabase } from "./db/client.js";
import { businessSubscriptions } from "./db/schema.js";
import { getNewYearPromoState, isNewYearPromoActive } from "./modules/saas/new-year-promo.js";
import {
  BusinessAccessDeniedError,
  BusinessProvisioningError, StoreManagementValidationError, StoreManagementConflictError,
  createBusinessWorkspace, createStore, updateStore, listBusinessStores, listAccessibleStores, listBusinessesForUser, type StoreInput,
  resolveBusinessContext,
  syncSupabaseIdentity
} from "./modules/business/business.service.js";
import { createSupabaseAdmin, createSupabaseAuth, readBearerToken, type VerifiedIdentity } from "./modules/auth/supabase-auth.js";
import {
  CatalogueValidationError, createProductCategory, updateProductCategory, findProductByBarcode, importProducts, importProductsWithOpeningStock,
  getInventoryBalances, InsufficientStockError, InventoryConflictError,
  listInventoryMovements, listProductCategories, listProducts, createProduct, type ProductInput,
  recordInventoryMovement, updateProduct
} from "./modules/inventory/inventory.service.js";
import { transferInventory, InventoryTransferValidationError } from "./modules/inventory/inventory-transfer.service.js";
import { listLowStockProducts, setInventoryReorderLevel, InventoryReorderValidationError } from "./modules/inventory/inventory-reorder.service.js";
import { startInventoryCount, listInventoryCounts, getInventoryCount, recordInventoryCountItem, completeInventoryCount, InventoryCountValidationError, InventoryCountConflictError } from "./modules/inventory/inventory-count.service.js";
import { createSale, getSale, listSales, SaleConflictError, SaleValidationError } from "./modules/sales/sales.service.js";
import {
  createSupplier, getGoodsReceipt, listGoodsReceipts, listSuppliers,
  PurchaseConflictError, PurchaseValidationError, receiveGoods
} from "./modules/purchasing/purchasing.service.js";
import { approvePurchaseOrder, cancelPurchaseOrder, createPurchaseOrder, listPurchaseOrders, PurchaseOrderConflictError, PurchaseOrderValidationError } from "./modules/purchasing/purchase-orders.service.js";
import {
  createSaleReturn, createSaleVoid, listSaleReturns, SaleReturnConflictError, SaleReturnValidationError
} from "./modules/sales/sales-return.service.js";
import {
  closeStoreDay, getCurrentStoreDay, getStoreOperatingSchedule,
  InsufficientCashDrawerBalanceError, openStoreDay, recordCashAdjustment,
  setStoreOperatingSchedule, StoreDayConflictError, StoreDayNotOpenError, StoreDayValidationError
} from "./modules/operations/store-day.service.js";
import { createExpense, ExpenseConflictError, ExpenseValidationError, listExpenses } from "./modules/finance/expense.service.js";
import { AccountingConflictError, AccountingValidationError, createJournalEntry, getBalanceSheet, getGeneralLedger, getProfitAndLoss, getTrialBalance, listJournalEntries, listLedgerAccounts, reverseJournalEntry } from "./modules/finance/accounting.service.js";
import { createCustomer, updateCustomer, CustomerConflictError, CustomerValidationError, getCustomer, listCustomers } from "./modules/customers/customer.service.js";
import { getBusinessIntelligence, getDailySummary, ReportValidationError } from "./modules/reports/reports.service.js";
import { runBusinessAgents, AgentValidationError } from "./modules/ai/agent.service.js";
import { getSubscriptionOverview, listSubscriptionPlans, listSubscriptionInvoices, startSubscriptionTrial, requestSubscriptionPlan, cancelSubscriptionAtPeriodEnd, reactivateSubscription, assertPlanCapacity, SubscriptionValidationError, SubscriptionConflictError } from "./modules/saas/subscription.service.js";
import { addTeamMember, inviteTeamMember, listTeamMembers, removeTeamMember, updateTeamMember, setTeamMemberStatus, TeamConflictError, TeamValidationError } from "./modules/team/team.service.js";
import { getSetupReadiness, saveSetupStep, updateBusinessProfile, SetupValidationError } from "./modules/setup/setup.service.js";
import { createRazorpaySubscription, processRazorpayWebhook, BillingValidationError, BillingConflictError } from "./modules/saas/razorpay.service.js";
import {
  createSupplierInvoice, listSupplierInvoices, recordSupplierInvoicePayment,
  SupplierPayableConflictError, SupplierPayableValidationError
} from "./modules/purchasing/supplier-payables.service.js";

type AccessTokenVerifier = (accessToken: string) => Promise<VerifiedIdentity | null>;
const verifiedIdentities = new WeakMap<FastifyRequest, VerifiedIdentity>();

async function authenticatedIdentity(
  request: FastifyRequest,
  reply: FastifyReply,
  verifyAccessToken?: AccessTokenVerifier
): Promise<VerifiedIdentity | null> {
  const cachedIdentity = verifiedIdentities.get(request);
  if (cachedIdentity) return cachedIdentity;
  let verify: AccessTokenVerifier;
  try {
    verify = verifyAccessToken ?? ((token) => createSupabaseAuth().verifyAccessToken(token));
  } catch {
    reply.code(503).send({ error: "Authentication is not configured." });
    return null;
  }

  const token = readBearerToken(request.headers.authorization);
  if (!token) {
    reply.code(401).send({ error: "A bearer access token is required." });
    return null;
  }

  const identity = await verify(token);
  if (!identity) {
    reply.code(401).send({ error: "The access token is invalid or expired." });
    return null;
  }
  if (!identity.emailVerifiedAt) {
    reply.code(403).send({ error: "Verify your email address before using business features." });
    return null;
  }
  verifiedIdentities.set(request, identity);
  return identity;
}


function headerValue(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name];
  return typeof value === "string" ? value : undefined;
}

async function authorizedBusinessContext(
  database: Awaited<ReturnType<typeof createDatabase>>,
  identity: VerifiedIdentity,
  request: FastifyRequest,
  requireStore = false
) {
  const businessId = headerValue(request, "x-business-id");
  const storeId = headerValue(request, "x-store-id");
  if (!businessId) throw new CatalogueValidationError("The X-Business-Id header is required.");
  if (requireStore && !storeId) throw new CatalogueValidationError("The X-Store-Id header is required for this operation.");
  await syncSupabaseIdentity(database.db, identity);
  const context = await resolveBusinessContext(database.db, {
    userId: identity.id, businessId, storeId
  });
  const route = request.routeOptions.url ?? request.url.split("?")[0] ?? "/";
  // Keep billing routes available so expired businesses can start a trial or request activation.
  // Every other business-scoped route requires an active subscription.
  if (!route.startsWith("/saas/") && !route.startsWith("/setup/") && route !== "/business-profile" && route !== "/business-context") {
    const [subscription] = await database.db.select().from(businessSubscriptions)
      .where(eq(businessSubscriptions.businessId, businessId)).limit(1);
    const now = new Date();
    if (isNewYearPromoActive(now, process.env.NEW_YEAR_PROMO_ENABLED)) return context;
    if (subscription?.status === "trialing" && subscription.trialEndsAt && subscription.trialEndsAt <= now) {
      const hasMandate = subscription.provider === "razorpay" && Boolean(subscription.providerSubscriptionId) && ["authenticated", "active", "pending", "halted"].includes(subscription.providerStatus ?? "");
      await database.db.update(businessSubscriptions).set({
        ...(hasMandate ? {} : { planId: "plan_starter" }),
        status: hasMandate ? "past_due" : "expired",
        currentPeriodStart: hasMandate ? subscription.currentPeriodStart : null,
        currentPeriodEnd: hasMandate ? subscription.trialEndsAt : null,
        gracePeriodEndsAt: hasMandate ? new Date(now.getTime() + 3 * 86400000) : null,
        cancelAtPeriodEnd: false, updatedAt: now
      }).where(eq(businessSubscriptions.id, subscription.id));
      if (!hasMandate) throw new SubscriptionConflictError("The Growth trial has ended. Activate a paid plan to continue using business operations.");
    }
    if (subscription?.status === "past_due" && subscription.gracePeriodEndsAt && subscription.gracePeriodEndsAt <= now) {
      await database.db.update(businessSubscriptions).set({ status: "expired", gracePeriodEndsAt: null, updatedAt: now })
        .where(eq(businessSubscriptions.id, subscription.id));
      throw new SubscriptionConflictError("The payment grace period has ended. Update your payment mandate to restore business operations.");
    }
    if (subscription?.status === "active" && subscription.cancelAtPeriodEnd &&
        subscription.currentPeriodEnd && subscription.currentPeriodEnd <= now) {
      await database.db.update(businessSubscriptions).set({ status: "canceled", canceledAt: now, updatedAt: now })
        .where(eq(businessSubscriptions.id, subscription.id));
      throw new SubscriptionConflictError("The subscription has ended. Activate a paid plan to continue using business operations.");
    }
    if (!subscription || !["active", "trialing"].includes(subscription.status) && !(subscription.status === "past_due" && subscription.gracePeriodEndsAt && subscription.gracePeriodEndsAt > now)) {
      throw new SubscriptionConflictError("An active subscription is required. Start the Growth trial or request paid plan activation.");
    }
  }
  return context;
}

function sendDomainError(reply: FastifyReply, error: unknown) {
  if (error instanceof BusinessAccessDeniedError) {
    return reply.code(403).send({ error: error.message });
  }
  if (error instanceof IntegrationValidationError || error instanceof SubscriptionValidationError || error instanceof AgentValidationError || error instanceof CatalogueValidationError || error instanceof InventoryCountValidationError || error instanceof InventoryTransferValidationError || error instanceof InventoryReorderValidationError || error instanceof BusinessProvisioningError || error instanceof StoreManagementValidationError || error instanceof SaleValidationError || error instanceof PurchaseValidationError || error instanceof SaleReturnValidationError || error instanceof StoreDayValidationError || error instanceof ExpenseValidationError || error instanceof CustomerValidationError || error instanceof ReportValidationError || error instanceof TeamValidationError || error instanceof SupplierPayableValidationError || error instanceof PurchaseOrderValidationError || error instanceof AccountingValidationError) {
    return reply.code(400).send({ error: error.message });
  }
  if (error instanceof IntegrationConflictError || error instanceof SubscriptionConflictError || error instanceof InventoryConflictError || error instanceof InventoryCountConflictError || error instanceof InsufficientStockError || error instanceof SaleConflictError || error instanceof PurchaseConflictError || error instanceof SaleReturnConflictError || error instanceof StoreDayConflictError || error instanceof StoreDayNotOpenError || error instanceof InsufficientCashDrawerBalanceError || error instanceof ExpenseConflictError || error instanceof CustomerConflictError || error instanceof TeamConflictError || error instanceof SupplierPayableConflictError || error instanceof StoreManagementConflictError || error instanceof PurchaseOrderConflictError || error instanceof AccountingConflictError) {
    return reply.code(409).send({ error: error.message });
  }
  return reply.code(503).send({ error: "The requested operation is temporarily unavailable." });
}

export function buildApp(dependencies: { createDatabase?: typeof createDatabase; verifyAccessToken?: AccessTokenVerifier } = {}) {
  const databaseFactory = dependencies.createDatabase ?? createDatabase;
  const verifyAccessToken = dependencies.verifyAccessToken;
  let databasePromise: Promise<Awaited<ReturnType<typeof createDatabase>>> | undefined;
  const getDatabase = () => {
    if (!databasePromise) {
      databasePromise = Promise.resolve().then(() => databaseFactory()).catch((error) => {
        databasePromise = undefined;
        throw error;
      });
    }
    return databasePromise;
  };
  const app = Fastify({
    logger: process.env.NODE_ENV !== "test" ? {
      redact: {
        paths: ["req.headers.authorization", "req.headers.cookie", "req.headers.x-device-token", `res.headers["set-cookie"]`],
        censor: "[REDACTED]"
      }
    } : false,
    bodyLimit: 1_048_576,
    requestTimeout: 30_000
  });
  // Keep the exact JSON bytes for Razorpay HMAC verification while still exposing parsed JSON to normal routes.
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (request, body, done) => {
    const rawBody = Buffer.from(body as Buffer);
    (request as FastifyRequest & { rawBody?: Buffer }).rawBody = rawBody;
    try { done(null, JSON.parse(rawBody.toString("utf8"))); }
    catch (error) { done(error as Error); }
  });
  const rateLimiter = createRequestRateLimiter();
  app.addHook("onRequest", async (request, reply) => {
    if (request.method === "OPTIONS") return;
    const route = request.routeOptions.url ?? request.url.split("?")[0] ?? "/";
    const isSensitive = route.startsWith("/auth") || route === "/team/invitations" || route === "/webhooks/razorpay" ||
      (route === "/businesses" && request.method === "POST");
    const bucket = isSensitive ? "sensitive" :
      (request.method === "GET" || request.method === "HEAD" ? "read" : "write");
    const limit = isSensitive ? 20 : bucket === "write" ? 120 : 300;
    const decision = rateLimiter.consume(`${request.ip}:${bucket}`, limit);
    reply.header("RateLimit-Limit", String(decision.limit));
    reply.header("RateLimit-Remaining", String(decision.remaining));
    reply.header("RateLimit-Reset", String(Math.ceil(decision.resetAt / 1000)));
    if (!decision.allowed) {
      reply.header("Retry-After", String(decision.retryAfterSeconds));
      return reply.code(429).send({ error: "Too many requests. Please retry after the rate-limit window." });
    }
  });
  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, "Unhandled API request error.");
    const statusCode = (error as { statusCode?: number }).statusCode;
    const status = statusCode && statusCode >= 400 && statusCode < 500
      ? statusCode : 500;
    const message = status === 400 ? "The request is invalid." :
      status === 413 ? "The request payload is too large." :
      "The server could not complete the request.";
    return reply.code(status).send({ error: message });
  });
  app.addHook("onClose", async () => {
    if (databasePromise) await (await databasePromise).close();
  });
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("Cache-Control", "no-store");
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    reply.header("X-Permitted-Cross-Domain-Policies", "none");
    reply.header("X-DNS-Prefetch-Control", "off");
    reply.header("Cross-Origin-Resource-Policy", "same-site");
    reply.header("X-Request-Id", _request.id);
    if (process.env.NODE_ENV === "production") {
      reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    return payload;
  });
  app.addHook("preHandler", async (request, reply) => {
    const route = request.routeOptions.url;
    if (route === "/health" || route === "/ready" || route === "/promo-status" || route === "/webhooks/razorpay") return;
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
  });

  const allowedOrigins = (process.env.WEB_ORIGINS || "http://localhost:3000")
    .split(",").map((origin) => origin.trim()).filter(Boolean);
  app.register(cors, {
    origin: allowedOrigins,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Authorization", "Content-Type", "x-business-id", "x-store-id"]
  });

  app.post("/webhooks/razorpay", async (request, reply) => {
    try {
      const rawBody = (request as FastifyRequest & { rawBody?: Buffer }).rawBody;
      if (!rawBody) return reply.code(400).send({ error: "Webhook raw body is unavailable." });
      const database = await getDatabase();
      const result = await processRazorpayWebhook(database.db, {
        rawBody,
        signature: typeof request.headers["x-razorpay-signature"] === "string" ? request.headers["x-razorpay-signature"] : undefined,
        eventId: typeof request.headers["x-razorpay-event-id"] === "string" ? request.headers["x-razorpay-event-id"] : undefined
      });
      return reply.code(200).send(result);
    } catch (error) {
      if (error instanceof BillingValidationError) return reply.code(400).send({ error: error.message });
      request.log.error({ err: error }, "Razorpay webhook processing failed.");
      return reply.code(503).send({ error: "Webhook processing is temporarily unavailable." });
    }
  });

  app.get("/promo-status", async () => getNewYearPromoState(new Date(), process.env.NEW_YEAR_PROMO_ENABLED));

  app.get("/health", async () => ({
    status: "ok",
    service: "kinbu-api",
    version: "0.1.0"
  }));

  app.get("/ready", async (_request, reply) => {
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      await database.db.run(sql`SELECT 1`);
      return { status: "ready", database: "reachable" };
    } catch {
      return reply.code(503).send({ status: "not_ready", database: "unavailable" });
    }
  });

  app.get("/auth/me", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const profile = await syncSupabaseIdentity(database.db, identity);
      return { user: profile };
    } catch {
      return reply.code(503).send({ error: "The application database is temporarily unavailable." });
    }
  });

  app.post<{
    Body: {
      businessName: string;
      storeName: string;
      storeCode: string;
      currencyCode?: string;
      timeZone?: string;
      referral_code?: string | null;
    };
  }>("/businesses", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        required: ["businessName", "storeName", "storeCode"],
        properties: {
          businessName: { type: "string", minLength: 1, maxLength: 180 },
          storeName: { type: "string", minLength: 1, maxLength: 180 },
          storeCode: { type: "string", minLength: 1, maxLength: 40 },
          currencyCode: { type: "string", minLength: 3, maxLength: 3 },
          timeZone: { type: "string", maxLength: 80 },
          referral_code: { type: ["string", "null"], maxLength: 512 }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      await syncSupabaseIdentity(database.db, identity);
      const workspace = await createBusinessWorkspace(database.db, {
        ownerUserId: identity.id,
        ...request.body,
        referralCode: request.body.referral_code
      });
      return reply.code(201).send(workspace);
    } catch (error) {
      if (error instanceof BusinessProvisioningError) {
        return reply.code(400).send({ error: error.message });
      }
      return reply.code(503).send({ error: "The business workspace could not be created." });
    }
  });


  app.get<{ Querystring: { q?: string; limit?: number; includeInactive?: string; categoryId?: string } }>("/products", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      return { products: await listProducts(database.db, context, request.query.q ?? "", request.query.limit, { includeInactive: request.query.includeInactive === "true", categoryId: request.query.categoryId }) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Body: {
      sku: string; name: string; baseUnit: string; sellingPriceMinor: number;
      costPriceMinor?: number; taxRateBps?: number; categoryId?: string | null;
      description?: string | null; brand?: string | null; hsnCode?: string | null; mrpMinor?: number | null; barcode?: string | null; barcodes?: string[];
    };
  }>("/products", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["sku", "name", "baseUnit", "sellingPriceMinor"],
        properties: {
          sku: { type: "string", minLength: 1, maxLength: 80 },
          name: { type: "string", minLength: 1, maxLength: 180 },
          baseUnit: { type: "string", minLength: 1, maxLength: 20 },
          sellingPriceMinor: { type: "integer", minimum: 0 },
          costPriceMinor: { type: "integer", minimum: 0 },
          taxRateBps: { type: "integer", minimum: 0, maximum: 10000 },
          categoryId: { type: ["string", "null"] },
          description: { type: ["string", "null"], maxLength: 1000 }, brand: { type: ["string", "null"], maxLength: 120 }, hsnCode: { type: ["string", "null"], maxLength: 8 }, mrpMinor: { type: ["integer", "null"], minimum: 0 },
          barcode: { type: ["string", "null"], maxLength: 64 }, barcodes: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 64 } }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      await assertPlanCapacity(database.db, context.businessId, "products");
      const product = await createProduct(database.db, context, request.body);
      return reply.code(201).send({ product });
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.get<{ Querystring: { productId?: string } }>("/inventory/balances", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { balances: await getInventoryBalances(database.db, context, request.query.productId) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.get("/inventory/low-stock", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { products: await listLowStockProducts(database.db, context) };
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.put<{
    Body: { productId: string; reorderPointMicros: number; reorderQuantityMicros?: number };
  }>("/inventory/reorder-levels", {
    schema: { body: { type: "object", additionalProperties: false, required: ["productId", "reorderPointMicros"], properties: {
      productId: { type: "string", minLength: 1 }, reorderPointMicros: { type: "integer", minimum: 0 },
      reorderQuantityMicros: { type: "integer", minimum: 0 }
    } } }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { level: await setInventoryReorderLevel(database.db, context, request.body) };
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.post<{
    Body: { productId: string; destinationStoreId: string; quantityMicros: number; idempotencyKey: string; note?: string | null };
  }>("/inventory/transfers", {
    schema: { body: { type: "object", additionalProperties: false, required: ["productId", "destinationStoreId", "quantityMicros", "idempotencyKey"], properties: {
      productId: { type: "string", minLength: 1 }, destinationStoreId: { type: "string", minLength: 1 },
      quantityMicros: { type: "integer", minimum: 1 }, idempotencyKey: { type: "string", minLength: 1, maxLength: 120 },
      note: { type: ["string", "null"], maxLength: 1000 }
    } } }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const source = await authorizedBusinessContext(database, identity, request, true);
      const destination = await resolveBusinessContext(database.db, {
        userId: identity.id, businessId: source.businessId, storeId: request.body.destinationStoreId
      });
      const result = await transferInventory(database.db, source, destination, request.body);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch (error) { return sendDomainError(reply, error); }
  });


  app.get<{ Querystring: { limit?: number } }>("/inventory/counts", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { counts: await listInventoryCounts(database.db, context, request.query.limit) };
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.post<{ Body: { note?: string | null } }>("/inventory/counts", {
    schema: { body: { type: "object", additionalProperties: false, properties: { note: { type: ["string", "null"], maxLength: 1000 } } } }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return reply.code(201).send(await startInventoryCount(database.db, context, request.body.note));
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.get<{ Params: { countId: string } }>("/inventory/counts/:countId", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await getInventoryCount(database.db, context, request.params.countId);
      return result ?? reply.code(404).send({ error: "Stock count not found." });
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.put<{ Params: { countId: string; productId: string }; Body: { countedQuantityMicros: number } }>("/inventory/counts/:countId/items/:productId", {
    schema: { body: { type: "object", additionalProperties: false, required: ["countedQuantityMicros"], properties: { countedQuantityMicros: { type: "integer", minimum: 0 } } } }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { item: await recordInventoryCountItem(database.db, context, request.params.countId, request.params.productId, request.body.countedQuantityMicros) };
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.post<{ Params: { countId: string } }>("/inventory/counts/:countId/complete", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return await completeInventoryCount(database.db, context, request.params.countId);
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.get("/inventory/movements", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { movements: await listInventoryMovements(database.db, context) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Body: {
      productId: string; movementType: string; quantityDeltaMicros: number;
      unitCostMinor?: number; idempotencyKey: string; note?: string | null;
      referenceType?: string | null; referenceId?: string | null;
    };
  }>("/inventory/movements", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["productId", "movementType", "quantityDeltaMicros", "idempotencyKey"],
        properties: {
          productId: { type: "string", minLength: 1 },
          movementType: { type: "string", enum: ["opening", "purchase_receipt", "sale", "customer_return", "supplier_return", "adjustment", "damage", "transfer_in", "transfer_out"] },
          quantityDeltaMicros: { type: "integer", not: { const: 0 } },
          unitCostMinor: { type: "integer", minimum: 0 },
          idempotencyKey: { type: "string", minLength: 1, maxLength: 160 },
          note: { type: ["string", "null"], maxLength: 1000 },
          referenceType: { type: ["string", "null"], maxLength: 80 },
          referenceId: { type: ["string", "null"], maxLength: 160 }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await recordInventoryMovement(database.db, context, request.body);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get<{ Querystring: { includeInactive?: string } }>("/product-categories", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      return { categories: await listProductCategories(database.db, context, request.query.includeInactive === "true") };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{ Body: { name: string; parentCategoryId?: string | null } }>("/product-categories", {
    schema: {
      body: {
        type: "object", additionalProperties: false, required: ["name"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 100 },
          parentCategoryId: { type: ["string", "null"] }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      const category = await createProductCategory(database.db, context, request.body);
      return reply.code(201).send({ category });
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.patch<{ Params: { categoryId: string }; Body: { name?: string; parentCategoryId?: string | null; isActive?: boolean } }>("/product-categories/:categoryId", {
    schema: { body: { type: "object", additionalProperties: false, minProperties: 1, properties: { name: { type: "string", minLength: 1, maxLength: 100 }, parentCategoryId: { type: ["string", "null"] }, isActive: { type: "boolean" } } } }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database = await getDatabase(); const context = await authorizedBusinessContext(database, identity, request);
      return { category: await updateProductCategory(database.db, context, request.params.categoryId, request.body) };
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.post<{ Body: { items: ProductInput[] } }>("/products/import", {
    schema: {
      body: {
        type: "object", additionalProperties: false, required: ["items"],
        properties: {
          items: {
            type: "array", minItems: 1, maxItems: 200,
            items: {
              type: "object", additionalProperties: false, required: ["sku", "name", "baseUnit", "sellingPriceMinor"],
              properties: {
                sku: { type: "string", minLength: 1, maxLength: 80 },
                name: { type: "string", minLength: 1, maxLength: 180 },
                baseUnit: { type: "string", minLength: 1, maxLength: 20 },
                sellingPriceMinor: { type: "integer", minimum: 0 },
                costPriceMinor: { type: "integer", minimum: 0 },
                taxRateBps: { type: "integer", minimum: 0, maximum: 10000 },
                categoryId: { type: ["string", "null"] },
                description: { type: ["string", "null"], maxLength: 1000 }, brand: { type: ["string", "null"], maxLength: 120 }, hsnCode: { type: ["string", "null"], maxLength: 8 }, mrpMinor: { type: ["integer", "null"], minimum: 0 },
                barcodes: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 64 } }
              }
            }
          }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      await assertPlanCapacity(database.db, context.businessId, "products", request.body.items.length);
      return await importProducts(database.db, context, request.body.items);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });
  app.post<{ Body: { items: Array<Record<string, unknown>> } }>("/products/import-batch", {
    schema: { body: { type: "object", additionalProperties: false, required: ["items"], properties: {
      items: { type: "array", minItems: 1, maxItems: 100, items: { type: "object", additionalProperties: false,
        required: ["name", "sku", "unit", "selling_price_inr"],
        properties: { name: { type: "string", minLength: 1, maxLength: 180 }, sku: { type: "string", minLength: 1, maxLength: 80 },
          unit: { type: "string", minLength: 1, maxLength: 20 }, barcode: { type: ["string", "null"], maxLength: 64 },
          categoryId: { type: ["string", "null"] }, categoryName: { type: ["string", "null"], maxLength: 100 }, cost_price_inr: { type: ["string", "number"] },
          selling_price_inr: { type: ["string", "number"] }, opening_stock: { type: ["string", "number"] },
          sourceRow: { type: "integer", minimum: 1 } } } }
    } } }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const toMinor = (value: unknown) => {
        const raw = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
        if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) throw new CatalogueValidationError("Prices must be non-negative INR amounts with at most 2 decimal places.");
        const minor = Math.round(Number(raw) * 100);
        if (!Number.isSafeInteger(minor)) throw new CatalogueValidationError("Price exceeds the supported integer-paise range.");
        return minor;
      };
      const toMicros = (value: unknown) => {
        const raw = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "0";
        if (!/^\d+(?:\.\d{1,6})?$/.test(raw)) throw new CatalogueValidationError("Opening stock must have at most 6 decimal places.");
        const micros = Math.round(Number(raw) * 1000000);
        if (!Number.isSafeInteger(micros)) throw new CatalogueValidationError("Opening stock exceeds the supported quantity range.");
        return micros;
      };
      const items = request.body.items.map((raw, index) => {
        const item = raw as Record<string, unknown>;
        const sourceRow = Number.isSafeInteger(item.sourceRow) ? Number(item.sourceRow) : index + 1;
        try {
          const barcode = typeof item.barcode === "string" && item.barcode.trim() ? item.barcode.trim() : null;
          return { name: String(item.name ?? ""), sku: String(item.sku ?? ""), baseUnit: String(item.unit ?? ""),
            costPriceMinor: toMinor(item.cost_price_inr ?? "0"), sellingPriceMinor: toMinor(item.selling_price_inr),
            openingStockMicros: toMicros(item.opening_stock ?? "0"),
            categoryName: typeof item.categoryName === "string" && item.categoryName.trim() ? item.categoryName.trim() : null,
            categoryId: typeof item.categoryId === "string" && item.categoryId ? item.categoryId : null,
            barcodes: barcode ? [barcode] : [], sourceRow };
        } catch (error) {
          return { name: "", sku: "", baseUnit: "each", sellingPriceMinor: 0, costPriceMinor: 0,
            openingStockMicros: 0, sourceRow, _conversionError: error instanceof Error ? error.message : "Invalid CSV row." };
        }
      });
      await assertPlanCapacity(database.db, context.businessId, "products", items.length);
      return await importProductsWithOpeningStock(database.db, context, items);
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.get<{ Params: { barcode: string } }>("/products/by-barcode/:barcode", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      const product = await findProductByBarcode(database.db, context, request.params.barcode);
      if (!product) return reply.code(404).send({ error: "Product not found." });
      return { product };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.post<{
    Body: {
      idempotencyKey: string; customerId?: string | null;
      items: Array<{ productId: string; quantityMicros: number; discountMinor?: number }>;
      payments: Array<{ method: string; amountMinor: number; cashReceivedMinor?: number; reference?: string | null }>;
    };
  }>("/sales", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["idempotencyKey", "items", "payments"],
        properties: {
          idempotencyKey: { type: "string", minLength: 1, maxLength: 160 },
          customerId: { type: ["string", "null"], minLength: 1 },
          items: {
            type: "array", minItems: 1, maxItems: 100,
            items: {
              type: "object", additionalProperties: false,
              required: ["productId", "quantityMicros"],
              properties: {
                productId: { type: "string", minLength: 1 },
                quantityMicros: { type: "integer", minimum: 1 },
                discountMinor: { type: "integer", minimum: 0 }
              }
            }
          },
          payments: {
            type: "array", minItems: 1, maxItems: 5,
            items: {
              type: "object", additionalProperties: false,
              required: ["method", "amountMinor"],
              properties: {
                method: { type: "string", enum: ["cash", "upi", "card", "bank_transfer", "other"] },
                amountMinor: { type: "integer", minimum: 1 },
                cashReceivedMinor: { type: "integer", minimum: 1 },
                reference: { type: ["string", "null"], maxLength: 160 }
              }
            }
          }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await createSale(database.db, context, request.body);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get<{ Querystring: { limit?: number } }>("/sales", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { sales: await listSales(database.db, context, request.query.limit) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.get<{ Params: { saleId: string } }>("/sales/:saleId", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await getSale(database.db, context, request.params.saleId);
      if (!result) return reply.code(404).send({ error: "Sale not found." });
      return result;
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get("/suppliers", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      const query = request.query as { limit?: string; offset?: string };
      return { suppliers: await listSuppliers(database.db, context, Number(query.limit ?? 50), Number(query.offset ?? 0)) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Body: { name: string; phone?: string | null; email?: string | null; gstin?: string | null };
  }>("/suppliers", {
    schema: {
      body: {
        type: "object", additionalProperties: false, required: ["name"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 180 },
          phone: { type: ["string", "null"], maxLength: 40 },
          email: { type: ["string", "null"], maxLength: 254 },
          gstin: { type: ["string", "null"], maxLength: 15 }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      const supplier = await createSupplier(database.db, context, request.body);
      return reply.code(201).send({ supplier });
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.get<{ Querystring: { limit?: number } }>("/purchasing/receipts", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { receipts: await listGoodsReceipts(database.db, context, request.query.limit) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.get<{ Params: { receiptId: string } }>("/purchasing/receipts/:receiptId", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await getGoodsReceipt(database.db, context, request.params.receiptId);
      if (!result) return reply.code(404).send({ error: "Goods receipt not found." });
      return result;
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Body: {
      supplierId: string; idempotencyKey: string; purchaseOrderId?: string | null;
      items: Array<{ productId: string; quantityMicros: number; unitCostMinor: number }>;
    };
  }>("/purchasing/receipts", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["supplierId", "idempotencyKey", "items"],
        properties: {
          supplierId: { type: "string", minLength: 1 },
          purchaseOrderId: { type: ["string", "null"], minLength: 1 },
          idempotencyKey: { type: "string", minLength: 1, maxLength: 160 },
          items: {
            type: "array", minItems: 1, maxItems: 100,
            items: {
              type: "object", additionalProperties: false,
              required: ["productId", "quantityMicros", "unitCostMinor"],
              properties: {
                productId: { type: "string", minLength: 1 },
                quantityMicros: { type: "integer", minimum: 1 },
                unitCostMinor: { type: "integer", minimum: 0 }
              }
            }
          }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await receiveGoods(database.db, context, request.body);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get<{ Params: { saleId: string } }>("/sales/:saleId/returns", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { returns: await listSaleReturns(database.db, context, request.params.saleId) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Params: { saleId: string };
    Body: {
      idempotencyKey: string; reason?: string | null;
      items: Array<{ saleItemId: string; quantityMicros: number; restock: boolean }>;
      refunds: Array<{ method: string; amountMinor: number; reference?: string | null }>;
    };
  }>("/sales/:saleId/returns", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["idempotencyKey", "items", "refunds"],
        properties: {
          idempotencyKey: { type: "string", minLength: 1, maxLength: 160 },
          reason: { type: ["string", "null"], maxLength: 500 },
          items: {
            type: "array", minItems: 1, maxItems: 100,
            items: {
              type: "object", additionalProperties: false,
              required: ["saleItemId", "quantityMicros", "restock"],
              properties: {
                saleItemId: { type: "string", minLength: 1 },
                quantityMicros: { type: "integer", minimum: 1 },
                restock: { type: "boolean" }
              }
            }
          },
          refunds: {
            type: "array", maxItems: 5,
            items: {
              type: "object", additionalProperties: false,
              required: ["method", "amountMinor"],
              properties: {
                method: { type: "string", enum: ["cash", "upi", "card", "bank_transfer", "other"] },
                amountMinor: { type: "integer", minimum: 1 },
                reference: { type: ["string", "null"], maxLength: 160 }
              }
            }
          }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await createSaleReturn(database.db, context, request.params.saleId, request.body);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.post<{
    Params: { saleId: string };
    Body: { idempotencyKey: string; reason?: string | null; refunds: Array<{ method: string; amountMinor: number; reference?: string | null }> };
  }>("/sales/:saleId/void", {
    schema: {
      body: {
        type: "object", additionalProperties: false, required: ["idempotencyKey", "refunds"],
        properties: {
          idempotencyKey: { type: "string", minLength: 1, maxLength: 160 },
          reason: { type: ["string", "null"], maxLength: 500 },
          refunds: {
            type: "array", minItems: 1, maxItems: 5,
            items: {
              type: "object", additionalProperties: false, required: ["method", "amountMinor"],
              properties: {
                method: { type: "string", enum: ["cash", "upi", "card", "bank_transfer", "other"] },
                amountMinor: { type: "integer", minimum: 1 },
                reference: { type: ["string", "null"], maxLength: 160 }
              }
            }
          }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await createSaleVoid(database.db, context, request.params.saleId, request.body);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.get("/operations/day/current", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { currentDay: await getCurrentStoreDay(database.db, context) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Body: { openingCashMinor: number; idempotencyKey: string; note?: string | null };
  }>("/operations/day/open", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["openingCashMinor", "idempotencyKey"],
        properties: {
          openingCashMinor: { type: "integer", minimum: 0 },
          idempotencyKey: { type: "string", minLength: 1, maxLength: 160 },
          note: { type: ["string", "null"], maxLength: 500 }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await openStoreDay(database.db, context, request.body);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Body: { closingCashCountedMinor: number; idempotencyKey: string; note?: string | null };
  }>("/operations/day/close", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["closingCashCountedMinor", "idempotencyKey"],
        properties: {
          closingCashCountedMinor: { type: "integer", minimum: 0 },
          idempotencyKey: { type: "string", minLength: 1, maxLength: 160 },
          note: { type: ["string", "null"], maxLength: 500 }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await closeStoreDay(database.db, context, request.body);
      return reply.code(result.replayed ? 200 : 200).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get("/operations/schedule", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { schedule: await getStoreOperatingSchedule(database.db, context) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.put<{
    Body: {
      days: Array<{
        dayOfWeek: number; isClosed: boolean; opensAt?: string | null; closesAt?: string | null;
      }>;
    };
  }>("/operations/schedule", {
    schema: {
      body: {
        type: "object", additionalProperties: false, required: ["days"],
        properties: {
          days: {
            type: "array", minItems: 7, maxItems: 7,
            items: {
              type: "object", additionalProperties: false,
              required: ["dayOfWeek", "isClosed"],
              properties: {
                dayOfWeek: { type: "integer", minimum: 0, maximum: 6 },
                isClosed: { type: "boolean" },
                opensAt: { type: ["string", "null"], pattern: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$" },
                closesAt: { type: ["string", "null"], pattern: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$" }
              }
            }
          }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { schedule: await setStoreOperatingSchedule(database.db, context, request.body.days) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get("/businesses", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      await syncSupabaseIdentity(database.db, identity);
      return { businesses: await listBusinessesForUser(database.db, identity.id) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.get<{ Params: { businessId: string } }>("/businesses/:businessId/stores", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      await syncSupabaseIdentity(database.db, identity);
      return {
        stores: await listAccessibleStores(database.db, {
          userId: identity.id, businessId: request.params.businessId
        })
      };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get<{ Params: { businessId: string }; Querystring: { includeInactive?: string } }>("/businesses/:businessId/stores/manage", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      if (context.businessId !== request.params.businessId) throw new BusinessAccessDeniedError();
      return { stores: await listBusinessStores(database.db, context, request.query.includeInactive === "true") };
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.post<{ Params: { businessId: string }; Body: StoreInput }>("/businesses/:businessId/stores", {
    schema: { body: { type: "object", additionalProperties: false, required: ["code", "name"], properties: {
      code: { type: "string", minLength: 1, maxLength: 40 }, name: { type: "string", minLength: 1, maxLength: 180 },
      timeZone: { type: "string", maxLength: 80 }, addressLine1: { type: ["string","null"], maxLength: 180 },
      addressLine2: { type: ["string","null"], maxLength: 180 }, city: { type: ["string","null"], maxLength: 100 },
      state: { type: ["string","null"], maxLength: 100 }, postalCode: { type: ["string","null"], maxLength: 20 },
      countryCode: { type: "string", minLength: 2, maxLength: 2 }
    }}}
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      if (context.businessId !== request.params.businessId) throw new BusinessAccessDeniedError();
      await assertPlanCapacity(database.db, context.businessId, "stores");
      return reply.code(201).send({ store: await createStore(database.db, context, request.body) });
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.patch<{ Params: { businessId: string; storeId: string }; Body: Partial<StoreInput> & { isActive?: boolean } }>("/businesses/:businessId/stores/:storeId", {
    schema: { body: { type: "object", additionalProperties: false, minProperties: 1, properties: {
      code: { type: "string", minLength: 1, maxLength: 40 }, name: { type: "string", minLength: 1, maxLength: 180 },
      timeZone: { type: "string", maxLength: 80 }, addressLine1: { type: ["string","null"], maxLength: 180 },
      addressLine2: { type: ["string","null"], maxLength: 180 }, city: { type: ["string","null"], maxLength: 100 },
      state: { type: ["string","null"], maxLength: 100 }, postalCode: { type: ["string","null"], maxLength: 20 },
      countryCode: { type: "string", minLength: 2, maxLength: 2 }, isActive: { type: "boolean" }
    }}}
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      if (context.businessId !== request.params.businessId) throw new BusinessAccessDeniedError();
      return { store: await updateStore(database.db, context, request.params.storeId, request.body) };
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.post<{
    Body: {
      eventType: "cash_in" | "cash_out" | "cash_drop" | "cash_payout";
      amountMinor: number; idempotencyKey: string; note?: string | null;
    };
  }>("/operations/cash-events", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["eventType", "amountMinor", "idempotencyKey"],
        properties: {
          eventType: { type: "string", enum: ["cash_in", "cash_out", "cash_drop", "cash_payout"] },
          amountMinor: { type: "integer", minimum: 1 },
          idempotencyKey: { type: "string", minLength: 1, maxLength: 160 },
          note: { type: ["string", "null"], maxLength: 500 }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await recordCashAdjustment(database.db, context, request.body);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get<{ Querystring: { limit?: number } }>("/expenses", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { expenses: await listExpenses(database.db, context, request.query.limit) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Body: {
      category: string; description: string; amountMinor: number;
      paymentMethod: string; idempotencyKey: string; reference?: string | null;
    };
  }>("/expenses", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["category", "description", "amountMinor", "paymentMethod", "idempotencyKey"],
        properties: {
          category: { type: "string", minLength: 1, maxLength: 80 },
          description: { type: "string", minLength: 1, maxLength: 500 },
          amountMinor: { type: "integer", minimum: 1 },
          paymentMethod: { type: "string", enum: ["cash", "upi", "card", "bank_transfer", "other"] },
          idempotencyKey: { type: "string", minLength: 1, maxLength: 160 },
          reference: { type: ["string", "null"], maxLength: 160 }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await createExpense(database.db, context, request.body);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get<{ Querystring: { q?: string; includeInactive?: string } }>("/customers", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      return { customers: await listCustomers(database.db, context, request.query.q, { includeInactive: request.query.includeInactive === "true" }) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Body: { name: string; phone?: string | null; email?: string | null; notes?: string | null; idempotencyKey: string };
  }>("/customers", {
    schema: {
      body: {
        type: "object", additionalProperties: false, required: ["name", "idempotencyKey"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 180 },
          phone: { type: ["string", "null"], maxLength: 40 },
          email: { type: ["string", "null"], maxLength: 254 },
          notes: { type: ["string", "null"], maxLength: 1000 },
          idempotencyKey: { type: "string", minLength: 1, maxLength: 160 }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      const result = await createCustomer(database.db, context, request.body);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.patch<{
    Params: { customerId: string };
    Body: { name?: string; phone?: string | null; email?: string | null; notes?: string | null; isActive?: boolean };
  }>("/customers/:customerId", {
    schema: { body: { type: "object", additionalProperties: false, minProperties: 1, properties: {
      name: { type: "string", minLength: 1, maxLength: 180 },
      phone: { type: ["string", "null"], maxLength: 40 },
      email: { type: ["string", "null"], maxLength: 254 },
      notes: { type: ["string", "null"], maxLength: 1000 },
      isActive: { type: "boolean" }
    }}}
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      const customer = await updateCustomer(database.db, context, request.params.customerId, request.body);
      if (!customer) return reply.code(404).send({ error: "Customer not found." });
      return { customer };
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.get<{ Params: { customerId: string } }>("/customers/:customerId", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      const result = await getCustomer(database.db, context, request.params.customerId);
      if (!result) return reply.code(404).send({ error: "Customer not found." });
      return result;
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get<{ Querystring: { from?: string; to?: string; scope?: "current_store" | "accessible_stores" } }>("/reports/business-intelligence", {
    schema: {
      querystring: {
        type: "object", additionalProperties: false,
        required: ["from", "to"],
        properties: {
          from: { type: "string", pattern: "^\\\d{4}-\\\d{2}-\\\d{2}$" },
          to: { type: "string", pattern: "^\\\d{4}-\\\d{2}-\\\d{2}$" },
          scope: { type: "string", enum: ["current_store", "accessible_stores"] }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { report: await getBusinessIntelligence(database.db, context, {
        from: request.query.from!, to: request.query.to!, scope: request.query.scope
      }) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{ Body: { from: string; to: string; scope?: "current_store" | "accessible_stores" } }>("/ai/agents/run", {
    schema: { body: { type: "object", additionalProperties: false, required: ["from", "to"],
      properties: { from: { type: "string", minLength: 10, maxLength: 10 }, to: { type: "string", minLength: 10, maxLength: 10 }, scope: { type: "string", enum: ["current_store", "accessible_stores"] } }
    } }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { run: await runBusinessAgents(database.db, context, request.body) };
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.get<{ Querystring: { date?: string } }>("/reports/daily-summary", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      return { summary: await getDailySummary(database.db, context, request.query.date) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.patch<{
    Params: { productId: string };
    Body: {
      sku: string; name: string; baseUnit: string; sellingPriceMinor: number;
      costPriceMinor?: number; taxRateBps?: number; categoryId?: string | null;
      description?: string | null; brand?: string | null; hsnCode?: string | null; mrpMinor?: number | null; barcode?: string | null; barcodes?: string[]; isActive?: boolean;
    };
  }>("/products/:productId", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["sku", "name", "baseUnit", "sellingPriceMinor"],
        properties: {
          sku: { type: "string", minLength: 1, maxLength: 80 },
          name: { type: "string", minLength: 1, maxLength: 180 },
          baseUnit: { type: "string", minLength: 1, maxLength: 20 },
          sellingPriceMinor: { type: "integer", minimum: 0 },
          costPriceMinor: { type: "integer", minimum: 0 },
          taxRateBps: { type: "integer", minimum: 0, maximum: 10000 },
          categoryId: { type: ["string", "null"] },
          description: { type: ["string", "null"], maxLength: 1000 },
          barcode: { type: ["string", "null"], maxLength: 80 }, barcodes: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 64 } },
          isActive: { type: "boolean" }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      const product = await updateProduct(database.db, context, request.params.productId, request.body);
      return { product };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get("/team/members", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      const query = request.query as { limit?: string; offset?: string };
      return { members: await listTeamMembers(database.db, context, Number(query.limit ?? 50), Number(query.offset ?? 0)) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Body: {
      email: string; roleKey: string;
      storeAccessMode: "all_stores" | "selected_stores"; storeIds?: string[];
    };
  }>("/team/members", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["email", "roleKey", "storeAccessMode"],
        properties: {
          email: { type: "string", minLength: 3, maxLength: 254 },
          roleKey: { type: "string", enum: ["admin", "manager", "cashier", "inventory"] },
          storeAccessMode: { type: "string", enum: ["all_stores", "selected_stores"] },
          storeIds: { type: "array", maxItems: 50, uniqueItems: true, items: { type: "string", minLength: 1 } }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      await assertPlanCapacity(database.db, context.businessId, "users");
      const result = await addTeamMember(database.db, context, request.body);
      return reply.code(201).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Body: {
      email: string; roleKey: string;
      storeAccessMode: "all_stores" | "selected_stores"; storeIds?: string[];
    };
  }>("/team/invitations", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["email", "roleKey", "storeAccessMode"],
        properties: {
          email: { type: "string", minLength: 3, maxLength: 254 },
          roleKey: { type: "string", enum: ["admin", "manager", "cashier", "inventory"] },
          storeAccessMode: { type: "string", enum: ["all_stores", "selected_stores"] },
          storeIds: { type: "array", maxItems: 50, uniqueItems: true, items: { type: "string", minLength: 1 } }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      await assertPlanCapacity(database.db, context.businessId, "users");
      const originHeader = request.headers.origin;
      const inviteOrigin = typeof originHeader === "string" && allowedOrigins.includes(originHeader)
        ? originHeader : allowedOrigins[0];
      const redirectTo = new URL("/auth/callback?next=/continue", inviteOrigin).toString();
      const admin = createSupabaseAdmin();
      const result = await inviteTeamMember(database.db, context, request.body,
        (email) => admin.inviteUserByEmail(email, redirectTo));
      return reply.code(201).send(result);
    } catch (error) {
      if (error instanceof TeamValidationError || error instanceof TeamConflictError || error instanceof BusinessAccessDeniedError) {
        return sendDomainError(reply, error);
      }
      request.log.error({ err: error }, "Unable to create team invitation.");
      return reply.code(503).send({ error: "Team invitations are not configured or could not be sent. Check the server-side Supabase invitation settings." });
    }
  });

  app.delete<{ Params: { membershipId: string } }>("/team/members/:membershipId", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      return await removeTeamMember(database.db, context, request.params.membershipId);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.patch<{
    Params: { membershipId: string };
    Body: {
      roleKey?: string;
      storeAccessMode?: "all_stores" | "selected_stores";
      storeIds?: string[];
      profile?: {
        employeeCode?: string | null; phone?: string | null; jobTitle?: string | null;
        employmentType?: "full_time" | "part_time" | "contract" | "temporary" | null;
        startDate?: string | null; notes?: string | null;
      };
    };
  }>("/team/members/:membershipId", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        properties: {
          roleKey: { type: "string", enum: ["admin", "manager", "cashier", "inventory"] },
          storeAccessMode: { type: "string", enum: ["all_stores", "selected_stores"] },
          storeIds: { type: "array", maxItems: 50, uniqueItems: true, items: { type: "string", minLength: 1 } },
          profile: {
            type: "object", additionalProperties: false,
            properties: {
              employeeCode: { type: ["string", "null"], maxLength: 40 },
              phone: { type: ["string", "null"], maxLength: 30 },
              jobTitle: { type: ["string", "null"], maxLength: 80 },
              employmentType: { type: ["string", "null"], enum: ["full_time", "part_time", "contract", "temporary", null] },
              startDate: { type: ["string", "null"], pattern: "^\d{4}-\d{2}-\d{2}$" },
              notes: { type: ["string", "null"], maxLength: 1000 }
            }
          }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      return await updateTeamMember(database.db, context, request.params.membershipId, request.body);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  for (const [action, status] of [["suspend", "suspended"], ["reactivate", "active"]] as const) {
    app.post<{ Params: { membershipId: string } }>(`/team/members/:membershipId/${action}`, async (request, reply) => {
      const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
      if (!identity) return reply;
      try {
        const database = await getDatabase();
        const context = await authorizedBusinessContext(database, identity, request);
        return await setTeamMemberStatus(database.db, context, request.params.membershipId, status);
      } catch (error) {
        return sendDomainError(reply, error);
      }
    });
  }



  app.post<{ Body: { planCode: string } }>("/saas/checkout", {
    schema: { body: { type: "object", additionalProperties: false, required: ["planCode"], properties: { planCode: { type: "string", enum: ["starter", "growth", "scale"] } } } }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      return reply.code(201).send(await createRazorpaySubscription(database.db, context, request.body.planCode));
    } catch (error) {
      if (error instanceof BillingValidationError) return reply.code(400).send({ error: error.message });
      if (error instanceof BillingConflictError) return reply.code(409).send({ error: error.message });
      return sendDomainError(reply, error);
    }
  });

  app.get("/saas/promo", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      return { ...getNewYearPromoState(new Date(), process.env.NEW_YEAR_PROMO_ENABLED), businessId: context.businessId };
    } catch (error) { return sendDomainError(reply, error); }
  });
  app.get("/saas/plans", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database=await getDatabase(); const context=await authorizedBusinessContext(database,identity,request); return {plans:await listSubscriptionPlans(database.db),businessId:context.businessId}; }
    catch(error){ return sendDomainError(reply,error); }
  });
  app.get("/saas/subscription", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database=await getDatabase(); const context=await authorizedBusinessContext(database,identity,request); return await getSubscriptionOverview(database.db,context); }
    catch(error){ return sendDomainError(reply,error); }
  });
  app.get("/saas/invoices", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database=await getDatabase(); const context=await authorizedBusinessContext(database,identity,request); return {invoices:await listSubscriptionInvoices(database.db,context)}; }
    catch(error){ return sendDomainError(reply,error); }
  });
  app.post("/saas/subscription/trial", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database=await getDatabase(); const context=await authorizedBusinessContext(database,identity,request); return reply.code(201).send(await startSubscriptionTrial(database.db,context)); }
    catch(error){ return sendDomainError(reply,error); }
  });
  app.post<{Body:{planCode:string;message?:string}} >("/saas/plan-requests", {schema:{body:{type:"object",additionalProperties:false,required:["planCode"],properties:{planCode:{type:"string",minLength:1,maxLength:40},message:{type:"string",maxLength:1000}}}}}, async (request,reply)=>{
    const identity=await authenticatedIdentity(request,reply,verifyAccessToken);if(!identity)return reply;
    try{const database=await getDatabase();const context=await authorizedBusinessContext(database,identity,request);return reply.code(201).send(await requestSubscriptionPlan(database.db,context,request.body));}
    catch(error){return sendDomainError(reply,error);}
  });
  app.post("/saas/subscription/cancel", async (request,reply)=>{
    const identity=await authenticatedIdentity(request,reply,verifyAccessToken);if(!identity)return reply;
    try{const database=await getDatabase();const context=await authorizedBusinessContext(database,identity,request);return await cancelSubscriptionAtPeriodEnd(database.db,context);}
    catch(error){return sendDomainError(reply,error);}
  });
  app.post("/saas/subscription/reactivate", async (request,reply)=>{
    const identity=await authenticatedIdentity(request,reply,verifyAccessToken);if(!identity)return reply;
    try{const database=await getDatabase();const context=await authorizedBusinessContext(database,identity,request);return await reactivateSubscription(database.db,context);}
    catch(error){return sendDomainError(reply,error);}
  });

  app.get("/setup/readiness", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      return await getSetupReadiness(database.db, context);
    } catch (error) { return sendDomainError(reply, error); }
  });

  app.put<{ Body: { businessType?: string | null; legalName?: string | null; phone?: string | null; email?: string | null; gstin?: string | null } }>("/business-profile", {
    schema: { body: { type: "object", additionalProperties: false, minProperties: 1, properties: {
      businessType: { type: ["string", "null"], enum: ["supermarket", "grocery", "department_store", "convenience_store", "other", null] },
      legalName: { type: ["string", "null"], maxLength: 180 }, phone: { type: ["string", "null"], maxLength: 24 },
      email: { type: ["string", "null"], maxLength: 254 }, gstin: { type: ["string", "null"], maxLength: 15 }
    } } }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      return { business: await updateBusinessProfile(database.db, context, request.body) };
    } catch (error) {
      if (error instanceof SetupValidationError) return reply.code(400).send({ error: error.message });
      return sendDomainError(reply, error);
    }
  });

  app.put<{ Params: { stepKey: string }; Body: { payload: Record<string, unknown> } }>("/setup/steps/:stepKey", {
    schema: { body: { type: "object", additionalProperties: false, required: ["payload"], properties: {
      payload: { type: "object", maxProperties: 20, additionalProperties: { type: ["string", "number", "boolean", "null"] } }
    } } }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    try {
      const database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      return await saveSetupStep(database.db, context, request.params.stepKey, request.body.payload);
    } catch (error) {
      if (error instanceof SetupValidationError) return reply.code(400).send({ error: error.message });
      return sendDomainError(reply, error);
    }
  });

  app.get("/business-context", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request);
      return { context };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get("/supplier-invoices", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const query = request.query as { limit?: string; offset?: string };
      return { invoices: await listSupplierInvoices(database.db, context, Number(query.limit ?? 50), Number(query.offset ?? 0)) };
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Body: {
      supplierId: string; invoiceNumber: string; totalMinor: number;
      dueDate?: string | null; goodsReceiptId?: string | null; idempotencyKey: string;
    };
  }>("/supplier-invoices", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["supplierId", "invoiceNumber", "totalMinor", "idempotencyKey"],
        properties: {
          supplierId: { type: "string", minLength: 1 },
          invoiceNumber: { type: "string", minLength: 1, maxLength: 100 },
          totalMinor: { type: "integer", minimum: 1 },
          dueDate: { type: ["string", "null"], pattern: "^\d{4}-\d{2}-\d{2}$" },
          goodsReceiptId: { type: ["string", "null"], minLength: 1 },
          idempotencyKey: { type: "string", minLength: 1, maxLength: 160 }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await createSupplierInvoice(database.db, context, request.body);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });

  app.post<{
    Params: { invoiceId: string };
    Body: { amountMinor: number; paymentMethod: string; idempotencyKey: string; reference?: string | null };
  }>("/supplier-invoices/:invoiceId/payments", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        required: ["amountMinor", "paymentMethod", "idempotencyKey"],
        properties: {
          amountMinor: { type: "integer", minimum: 1 },
          paymentMethod: { type: "string", enum: ["cash", "upi", "card", "bank_transfer", "other"] },
          idempotencyKey: { type: "string", minLength: 1, maxLength: 160 },
          reference: { type: ["string", "null"], maxLength: 160 }
        }
      }
    }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken);
    if (!identity) return reply;
    let database: Awaited<ReturnType<typeof createDatabase>> | undefined;
    try {
      database = await getDatabase();
      const context = await authorizedBusinessContext(database, identity, request, true);
      const result = await recordSupplierInvoicePayment(database.db, context, request.params.invoiceId, request.body);
      return reply.code(result.replayed ? 200 : 201).send(result);
    } catch (error) {
      return sendDomainError(reply, error);
    }
  });


  app.get("/purchasing/orders", async (request, reply) => {
    const identity=await authenticatedIdentity(request,reply,verifyAccessToken);if(!identity)return reply;
    try{const database=await getDatabase();const context=await authorizedBusinessContext(database,identity,request,true);const query=request.query as {limit?:string;offset?:string};return{orders:await listPurchaseOrders(database.db,context,Number(query.limit??50),Number(query.offset??0))};}catch(error){return sendDomainError(reply,error);}
  });
  app.post<{Body:{supplierId:string;idempotencyKey:string;expectedDeliveryDate?:string|null;notes?:string|null;items:Array<{productId:string;quantityMicros:number;unitCostMinor:number}>}}>("/purchasing/orders",{
    schema:{body:{type:"object",additionalProperties:false,required:["supplierId","idempotencyKey","items"],properties:{
      supplierId:{type:"string",minLength:1},idempotencyKey:{type:"string",minLength:1,maxLength:160},expectedDeliveryDate:{type:["string","null"],pattern:"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"},notes:{type:["string","null"],maxLength:1000},
      items:{type:"array",minItems:1,maxItems:100,items:{type:"object",additionalProperties:false,required:["productId","quantityMicros","unitCostMinor"],properties:{productId:{type:"string",minLength:1},quantityMicros:{type:"integer",minimum:1},unitCostMinor:{type:"integer",minimum:0}}}}
    }}}
  },async(request,reply)=>{const identity=await authenticatedIdentity(request,reply,verifyAccessToken);if(!identity)return reply;try{const database=await getDatabase();const context=await authorizedBusinessContext(database,identity,request,true);const result=await createPurchaseOrder(database.db,context,request.body);return reply.code(result.replayed?200:201).send(result);}catch(error){return sendDomainError(reply,error);}});
  app.post<{Params:{orderId:string}}>("/purchasing/orders/:orderId/approve",async(request,reply)=>{const identity=await authenticatedIdentity(request,reply,verifyAccessToken);if(!identity)return reply;try{const database=await getDatabase();const context=await authorizedBusinessContext(database,identity,request,true);const order=await approvePurchaseOrder(database.db,context,request.params.orderId);if(!order)return reply.code(404).send({error:"Purchase order not found."});return{order};}catch(error){return sendDomainError(reply,error);}});
  app.post<{Params:{orderId:string}}>("/purchasing/orders/:orderId/cancel",async(request,reply)=>{const identity=await authenticatedIdentity(request,reply,verifyAccessToken);if(!identity)return reply;try{const database=await getDatabase();const context=await authorizedBusinessContext(database,identity,request,true);const order=await cancelPurchaseOrder(database.db,context,request.params.orderId);if(!order)return reply.code(404).send({error:"Purchase order not found."});return{order};}catch(error){return sendDomainError(reply,error);}});


  app.get("/accounting/accounts", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database = await getDatabase(); const context = await authorizedBusinessContext(database, identity, request, true); return { accounts: await listLedgerAccounts(database.db, context) }; }
    catch (error) { return sendDomainError(reply, error); }
  });
  app.get<{ Querystring: { limit?: number } }>("/accounting/journals", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database = await getDatabase(); const context = await authorizedBusinessContext(database, identity, request, true); return { entries: await listJournalEntries(database.db, context, request.query.limit) }; }
    catch (error) { return sendDomainError(reply, error); }
  });
  app.post<{ Body: { entryDate?: string; description: string; idempotencyKey: string; lines: Array<{ accountCode: string; debitMinor?: number; creditMinor?: number; description?: string | null }> } }>("/accounting/journals", {
    schema: { body: { type: "object", additionalProperties: false, required: ["description","idempotencyKey","lines"], properties: {
      entryDate: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" }, description: { type: "string", minLength: 1, maxLength: 500 },
      idempotencyKey: { type: "string", minLength: 1, maxLength: 160 },
      lines: { type: "array", minItems: 2, maxItems: 100, items: { type: "object", additionalProperties: false, required: ["accountCode"], properties: {
        accountCode: { type: "string", minLength: 1, maxLength: 20 }, debitMinor: { type: "integer", minimum: 0 }, creditMinor: { type: "integer", minimum: 0 }, description: { type: ["string","null"], maxLength: 300 }
      } } }
    } } }
  }, async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database = await getDatabase(); const context = await authorizedBusinessContext(database, identity, request, true); const result = await createJournalEntry(database.db, context, request.body); return reply.code(result.replayed ? 200 : 201).send(result); }
    catch (error) { return sendDomainError(reply, error); }
  });
  app.post<{ Params: { entryId: string } }>("/accounting/journals/:entryId/reverse", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database = await getDatabase(); const context = await authorizedBusinessContext(database, identity, request, true); const result = await reverseJournalEntry(database.db, context, request.params.entryId); if (!result) return reply.code(404).send({ error: "Journal entry not found." }); return result; }
    catch (error) { return sendDomainError(reply, error); }
  });
  app.get<{ Querystring: { asOf?: string } }>("/accounting/reports/trial-balance", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database = await getDatabase(); const context = await authorizedBusinessContext(database, identity, request, true); return getTrialBalance(database.db, context, request.query.asOf ?? new Date().toISOString().slice(0,10)); }
    catch (error) { return sendDomainError(reply, error); }
  });
  app.get<{ Querystring: { from?: string; to?: string } }>("/accounting/reports/profit-and-loss", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database = await getDatabase(); const context = await authorizedBusinessContext(database, identity, request, true); const today = new Date().toISOString().slice(0,10); return getProfitAndLoss(database.db, context, request.query.from ?? `${today.slice(0,4)}-01-01`, request.query.to ?? today); }
    catch (error) { return sendDomainError(reply, error); }
  });
  app.get<{ Querystring: { asOf?: string } }>("/accounting/reports/balance-sheet", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database = await getDatabase(); const context = await authorizedBusinessContext(database, identity, request, true); return getBalanceSheet(database.db, context, request.query.asOf ?? new Date().toISOString().slice(0,10)); }
    catch (error) { return sendDomainError(reply, error); }
  });
  app.get<{ Querystring: { accountCode?: string; from?: string; to?: string } }>("/accounting/reports/general-ledger", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database = await getDatabase(); const context = await authorizedBusinessContext(database, identity, request, true); const today = new Date().toISOString().slice(0,10); return getGeneralLedger(database.db, context, request.query.accountCode ?? "", request.query.from ?? `${today.slice(0,4)}-01-01`, request.query.to ?? today); }
    catch (error) { return sendDomainError(reply, error); }
  });


  app.get("/integrations/hardware/devices", async (request, reply) => {
    const identity = await authenticatedIdentity(request, reply, verifyAccessToken); if (!identity) return reply;
    try { const database=await getDatabase(); const context=await authorizedBusinessContext(database,identity,request,true); return {devices:await listHardwareDevices(database.db,context)}; }
    catch(error){ return sendDomainError(reply,error); }
  });
  app.post<{Body:{deviceType:string;name:string;manufacturer?:string;model?:string;connectionMode:string}}>(
    "/integrations/hardware/devices",
    {schema:{body:{type:"object",additionalProperties:false,required:["deviceType","name","connectionMode"],properties:{
      deviceType:{type:"string",enum:["barcode_scanner","receipt_printer","cash_drawer","weighing_scale","customer_display","payment_terminal","label_printer"]},
      name:{type:"string",minLength:1,maxLength:100},manufacturer:{type:"string",maxLength:80},model:{type:"string",maxLength:80},
      connectionMode:{type:"string",enum:["keyboard_wedge","browser_print","local_bridge","serial","usb","network","vendor_sdk"]}
    }}}},
    async(request,reply)=>{const identity=await authenticatedIdentity(request,reply,verifyAccessToken);if(!identity)return reply;
      try{const database=await getDatabase();const context=await authorizedBusinessContext(database,identity,request,true);const result=await registerHardwareDevice(database.db,context,request.body);return reply.code(201).send(result);}
      catch(error){return sendDomainError(reply,error);}
    }
  );
  app.patch<{Params:{deviceId:string};Body:{status:"active"|"disabled"|"retired"}}>(
    "/integrations/hardware/devices/:deviceId",
    {schema:{body:{type:"object",additionalProperties:false,required:["status"],properties:{status:{type:"string",enum:["active","disabled","retired"]}}}}},
    async(request,reply)=>{const identity=await authenticatedIdentity(request,reply,verifyAccessToken);if(!identity)return reply;
      try{const database=await getDatabase();const context=await authorizedBusinessContext(database,identity,request,true);return await updateHardwareDevice(database.db,context,request.params.deviceId,request.body);}
      catch(error){return sendDomainError(reply,error);}
    }
  );
  app.post<{Params:{deviceId:string}}>(
    "/integrations/hardware/devices/:deviceId/heartbeat",
    async(request,reply)=>{try{const database=await getDatabase();const token=request.headers["x-device-token"];return await recordHardwareHeartbeat(database.db,request.params.deviceId,typeof token==="string"?token:"");}
      catch(error){return sendDomainError(reply,error);}
    }
  );
  app.get("/integrations/connections",async(request,reply)=>{const identity=await authenticatedIdentity(request,reply,verifyAccessToken);if(!identity)return reply;
    try{const database=await getDatabase();const context=await authorizedBusinessContext(database,identity,request);return {connections:await listIntegrationConnections(database.db,context)};}
    catch(error){return sendDomainError(reply,error);}
  });
  app.post<{Body:{providerKey:string;category:string;displayName:string;externalAccountRef?:string;settings?:Record<string,unknown>}}>(
    "/integrations/connections",
    {schema:{body:{type:"object",additionalProperties:false,required:["providerKey","category","displayName"],properties:{
      providerKey:{type:"string",minLength:1,maxLength:60},category:{type:"string",enum:["payments","accounting","ecommerce","logistics","messaging","other"]},
      displayName:{type:"string",minLength:1,maxLength:120},externalAccountRef:{type:"string",maxLength:160},settings:{type:"object"}
    }}}},
    async(request,reply)=>{const identity=await authenticatedIdentity(request,reply,verifyAccessToken);if(!identity)return reply;
      try{const database=await getDatabase();const context=await authorizedBusinessContext(database,identity,request);return reply.code(201).send({connection:await createIntegrationConnection(database.db,context,request.body)});}
      catch(error){return sendDomainError(reply,error);}
    }
  );
  app.patch<{Params:{connectionId:string};Body:{status:"configuration_required"|"disabled";displayName?:string;externalAccountRef?:string|null;settings?:Record<string,unknown>}}>(
    "/integrations/connections/:connectionId",
    {schema:{body:{type:"object",additionalProperties:false,required:["status"],properties:{
      status:{type:"string",enum:["configuration_required","disabled"]},displayName:{type:"string",minLength:1,maxLength:120},
      externalAccountRef:{type:["string","null"],maxLength:160},settings:{type:"object"}
    }}}},
    async(request,reply)=>{const identity=await authenticatedIdentity(request,reply,verifyAccessToken);if(!identity)return reply;
      try{const database=await getDatabase();const context=await authorizedBusinessContext(database,identity,request);return await updateIntegrationConnection(database.db,context,request.params.connectionId,request.body);}
      catch(error){return sendDomainError(reply,error);}
    }
  );

  return app;
}
