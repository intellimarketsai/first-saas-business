import { and, eq, gte, inArray, lt, lte, or } from "drizzle-orm";
import {
  cashDrawerEvents, expenses, inventoryBalances, inventoryReorderLevels,
  membershipStoreAccess, purchaseOrderItems, purchaseOrders, saleItems, salePayments, saleRefunds,
  saleReturnItems, saleReturns, sales, storeDaySessions, stores,
  supplierInvoicePayments, supplierInvoices
} from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import type { RetailBusinessContext } from "../inventory/inventory.service.js";

type BusinessIntelligenceContext = RetailBusinessContext & {
  membershipId: string;
  storeAccessMode: "all_stores" | "selected_stores";
};

export class ReportValidationError extends Error {
  constructor(message: string) { super(message); this.name = "ReportValidationError"; }
}

function localDate(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function safeReportSum(values: number[], label: string) {
  const total = values.reduce((sum, value) => sum + BigInt(value), 0n);
  if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(Number.MIN_SAFE_INTEGER)) throw new ReportValidationError(label + " exceeds the safe integer reporting range.");
  return Number(total);
}
const sum = (rows: Array<Record<string, any>>, field: string) => safeReportSum(rows.map(row => Number(row[field] ?? 0)), field);

export async function getDailySummary(db: any, context: RetailBusinessContext, requestedDate?: string) {
  assertPermission(context, "reports.read");
  const storeId = context.storeId;
  if (!storeId) throw new ReportValidationError("A store-scoped business context is required.");
  const [store] = await db.select({ timeZone: stores.timeZone }).from(stores).where(and(
    eq(stores.id, storeId), eq(stores.businessId, context.businessId)
  )).limit(1);
  if (!store) throw new ReportValidationError("The selected store was not found.");
  const businessDate = requestedDate ?? localDate(new Date(), store.timeZone);
  const parsedDate = new Date(`${businessDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== businessDate) {
    throw new ReportValidationError("Date must use YYYY-MM-DD format.");
  }
  const [session] = await db.select().from(storeDaySessions).where(and(
    eq(storeDaySessions.businessId, context.businessId),
    eq(storeDaySessions.storeId, storeId),
    eq(storeDaySessions.businessDate, businessDate)
  )).limit(1);
  if (!session) {
    return {
      businessDate, session: null,
      salesCount: 0, subtotalMinor: 0, discountMinor: 0, taxMinor: 0,
      salesTotalMinor: 0, refundsTotalMinor: 0, netSalesMinor: 0,
      expensesTotalMinor: 0, expenseCount: 0, returnCount: 0,
      cashSalesMinor: 0, cashRefundsMinor: 0, expectedCashMinor: 0,
      closingCashCountedMinor: null, cashVarianceMinor: null,
      paymentBreakdown: [], expenseBreakdown: [], topProducts: []
    };
  }

  const from = new Date(session.openedAt);
  const to = session.closedAt ? new Date(session.closedAt) : new Date();
  const window = (column: any) => and(gte(column, from), lte(column, to));
  const salesRows = await db.select().from(sales).where(and(
    eq(sales.businessId, context.businessId), eq(sales.storeId, storeId), window(sales.createdAt)
  ));
  const saleIds = salesRows.map((row: { id: string }) => row.id);
  const returnRows = await db.select().from(saleReturns).where(and(
    eq(saleReturns.businessId, context.businessId), eq(saleReturns.storeId, storeId), window(saleReturns.createdAt)
  ));
  const returnIds = returnRows.map((row: { id: string }) => row.id);
  const expenseRows = await db.select().from(expenses).where(and(
    eq(expenses.businessId, context.businessId), eq(expenses.storeId, storeId), window(expenses.incurredAt)
  ));
  const paymentRows = saleIds.length ? await db.select().from(salePayments).where(and(
    eq(salePayments.businessId, context.businessId), eq(salePayments.storeId, storeId),
    inArray(salePayments.saleId, saleIds)
  )) : [];
  const refundRows = returnIds.length ? await db.select().from(saleRefunds).where(and(
    eq(saleRefunds.businessId, context.businessId), eq(saleRefunds.storeId, storeId),
    inArray(saleRefunds.returnId, returnIds)
  )) : [];
  const itemRows = saleIds.length ? await db.select().from(saleItems).where(and(
    eq(saleItems.businessId, context.businessId), eq(saleItems.storeId, storeId),
    inArray(saleItems.saleId, saleIds)
  )) : [];
  const returnItemRows = returnIds.length ? await db.select().from(saleReturnItems).where(and(
    eq(saleReturnItems.businessId, context.businessId), eq(saleReturnItems.storeId, storeId),
    inArray(saleReturnItems.returnId, returnIds)
  )) : [];
  const drawerRows = await db.select().from(cashDrawerEvents).where(and(
    eq(cashDrawerEvents.businessId, context.businessId), eq(cashDrawerEvents.storeId, storeId),
    eq(cashDrawerEvents.sessionId, session.id)
  ));

  const paymentBreakdown = [...new Set(paymentRows.map((row: { method: string }) => row.method))].map((method) => ({
    method, amountMinor: paymentRows.filter((row: { method: string }) => row.method === method)
      .reduce((total: number, row: { amountMinor: number }) => safeReportSum([total, row.amountMinor], "Payment total"), 0)
  }));
  const expenseBreakdown = [...new Set(expenseRows.map((row: { category: string }) => row.category))].map((category) => ({
    category, amountMinor: expenseRows.filter((row: { category: string }) => row.category === category)
      .reduce((total: number, row: { amountMinor: number }) => safeReportSum([total, row.amountMinor], "Breakdown total"), 0)
  }));
  const productIds = [...new Set(itemRows.map((row: { productId: string }) => row.productId))];
  const topProducts = productIds.map((productId) => {
    const sold = itemRows.filter((row: { productId: string }) => row.productId === productId);
    const returned = returnItemRows.filter((row: { productId: string }) => row.productId === productId);
    return {
      productId, name: sold[0]?.productNameSnapshot ?? productId,
      quantitySoldMicros: safeReportSum(sold.map((row: { quantityMicros: number }) => row.quantityMicros), "Quantity sold"),
      quantityReturnedMicros: safeReportSum(returned.map((row: { quantityMicros: number }) => row.quantityMicros), "Quantity returned"),
      salesMinor: safeReportSum(sold.map((row: { lineTotalMinor: number }) => row.lineTotalMinor), "Product sales"),
      refundsMinor: safeReportSum(returned.map((row: { refundMinor: number }) => row.refundMinor), "Product refunds")
    };
  }).sort((a, b) => b.quantitySoldMicros - a.quantitySoldMicros).slice(0, 10);
  const expectedCashMinor = safeReportSum(drawerRows.map((row: { amountDeltaMinor: number }) => row.amountDeltaMinor), "Cash drawer total");
  const cashSalesMinor = paymentRows.filter((row: { method: string }) => row.method === "cash")
    .reduce((total: number, row: { amountMinor: number }) => safeReportSum([total, row.amountMinor], "Breakdown total"), 0);
  const cashRefundsMinor = refundRows.filter((row: { method: string }) => row.method === "cash")
    .reduce((total: number, row: { amountMinor: number }) => safeReportSum([total, row.amountMinor], "Breakdown total"), 0);
  const salesTotalMinor = sum(salesRows, "totalMinor");
  const refundsTotalMinor = sum(returnRows, "refundTotalMinor");
  return {
    businessDate,
    session: { id: session.id, status: session.status, openedAt: session.openedAt, closedAt: session.closedAt },
    salesCount: salesRows.length,
    subtotalMinor: sum(salesRows, "subtotalMinor"),
    discountMinor: sum(salesRows, "discountMinor"),
    taxMinor: sum(salesRows, "taxMinor"),
    salesTotalMinor, refundsTotalMinor, netSalesMinor: salesTotalMinor - refundsTotalMinor,
    expensesTotalMinor: sum(expenseRows, "amountMinor"), expenseCount: expenseRows.length,
    returnCount: returnRows.length, cashSalesMinor, cashRefundsMinor,
    expectedCashMinor: session.expectedCashMinor ?? expectedCashMinor,
    closingCashCountedMinor: session.closingCashCountedMinor,
    cashVarianceMinor: session.varianceMinor,
    paymentBreakdown, expenseBreakdown, topProducts
  };
}


function validReportDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function shiftDate(value: string, days: number) {
  const date = new Date(value + "T00:00:00.000Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function localMidnightUtc(value: string, timeZone: string) {
  const [year, month, day] = value.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day, 0, 0, 0);
  let guess = target;
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date(guess));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const represented = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day),
      Number(values.hour), Number(values.minute), Number(values.second));
    guess += target - represented;
  }
  return new Date(guess);
}

function moneyFromQuantity(unitCostMinor: number, quantityMicros: number) {
  return Number((BigInt(unitCostMinor) * BigInt(quantityMicros) + 500_000n) / 1_000_000n);
}

function dateInZone(value: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(value);
  const fields = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

export async function getBusinessIntelligence(db: any, context: BusinessIntelligenceContext, input: {
  from: string; to: string; scope?: "current_store" | "accessible_stores";
}) {
  assertPermission(context, "reports.read");
  if (!context.storeId) throw new ReportValidationError("A store-scoped business context is required.");
  const { from, to } = input;
  if (!validReportDate(from) || !validReportDate(to) || from > to) {
    throw new ReportValidationError("Provide a valid report date range using YYYY-MM-DD.");
  }
  const dayCount = Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000) + 1;
  if (dayCount > 366) throw new ReportValidationError("Business intelligence date ranges are limited to 366 days.");
  const scope = input.scope ?? "accessible_stores";
  if (scope !== "current_store" && scope !== "accessible_stores") {
    throw new ReportValidationError("Unsupported report scope.");
  }

  let accessibleStores: any[];
  if (context.storeAccessMode === "all_stores") {
    accessibleStores = await db.select({
      id: stores.id, name: stores.name, code: stores.code, timeZone: stores.timeZone
    }).from(stores).where(and(eq(stores.businessId, context.businessId), eq(stores.isActive, true))).orderBy(stores.name);
  } else {
    accessibleStores = await db.select({
      id: stores.id, name: stores.name, code: stores.code, timeZone: stores.timeZone
    }).from(membershipStoreAccess).innerJoin(stores, and(
      eq(membershipStoreAccess.businessId, stores.businessId),
      eq(membershipStoreAccess.storeId, stores.id)
    )).where(and(
      eq(membershipStoreAccess.businessId, context.businessId),
      eq(membershipStoreAccess.membershipId, context.membershipId),
      eq(stores.isActive, true)
    )).orderBy(stores.name);
  }
  if (scope === "current_store") accessibleStores = accessibleStores.filter((store) => store.id === context.storeId);
  if (!accessibleStores.some((store) => store.id === context.storeId)) {
    throw new ReportValidationError("The selected store is not available in this report scope.");
  }
  const storeIds = accessibleStores.map((store) => store.id);
  const timeZones = new Map(accessibleStores.map((store) => [store.id, store.timeZone]));
  const storeWindows = accessibleStores.map((store) => ({
    storeId: store.id,
    start: localMidnightUtc(from, store.timeZone),
    end: localMidnightUtc(shiftDate(to, 1), store.timeZone)
  }));
  const [salesRows, returnRows, expenseRows, orderRows] = await Promise.all([
    db.select().from(sales).where(and(eq(sales.businessId, context.businessId), or(...storeWindows.map((window) => and(
      eq(sales.storeId, window.storeId), gte(sales.createdAt, window.start), lt(sales.createdAt, window.end)
    ))))),
    db.select().from(saleReturns).where(and(eq(saleReturns.businessId, context.businessId), or(...storeWindows.map((window) => and(
      eq(saleReturns.storeId, window.storeId), gte(saleReturns.createdAt, window.start), lt(saleReturns.createdAt, window.end)
    ))))),
    db.select().from(expenses).where(and(eq(expenses.businessId, context.businessId), or(...storeWindows.map((window) => and(
      eq(expenses.storeId, window.storeId), gte(expenses.incurredAt, window.start), lt(expenses.incurredAt, window.end)
    ))))),
    db.select().from(purchaseOrders).where(and(eq(purchaseOrders.businessId, context.businessId), or(...storeWindows.map((window) => and(
      eq(purchaseOrders.storeId, window.storeId), gte(purchaseOrders.createdAt, window.start), lt(purchaseOrders.createdAt, window.end)
    )))))
  ]);

  const saleIds = salesRows.map((row: any) => row.id);
  const returnIds = returnRows.map((row: any) => row.id);
  const [paymentRows, refundRows, itemRows, returnItemRows, balanceRows, reorderRows, invoiceRows] = await Promise.all([
    saleIds.length ? db.select().from(salePayments).where(and(
      eq(salePayments.businessId, context.businessId), inArray(salePayments.storeId, storeIds),
      inArray(salePayments.saleId, saleIds)
    )) : [],
    returnIds.length ? db.select().from(saleRefunds).where(and(
      eq(saleRefunds.businessId, context.businessId), inArray(saleRefunds.storeId, storeIds),
      inArray(saleRefunds.returnId, returnIds)
    )) : [],
    saleIds.length ? db.select().from(saleItems).where(and(
      eq(saleItems.businessId, context.businessId), inArray(saleItems.storeId, storeIds),
      inArray(saleItems.saleId, saleIds)
    )) : [],
    returnIds.length ? db.select().from(saleReturnItems).where(and(
      eq(saleReturnItems.businessId, context.businessId), inArray(saleReturnItems.storeId, storeIds),
      inArray(saleReturnItems.returnId, returnIds)
    )) : [],
    db.select().from(inventoryBalances).where(and(
      eq(inventoryBalances.businessId, context.businessId), inArray(inventoryBalances.storeId, storeIds)
    )),
    db.select().from(inventoryReorderLevels).where(and(
      eq(inventoryReorderLevels.businessId, context.businessId), inArray(inventoryReorderLevels.storeId, storeIds)
    )),
    db.select().from(supplierInvoices).where(and(
      eq(supplierInvoices.businessId, context.businessId), inArray(supplierInvoices.storeId, storeIds)
    ))
  ]);
  const invoiceIds = invoiceRows.map((row: any) => row.id);
  const invoicePayments = invoiceIds.length ? await db.select().from(supplierInvoicePayments).where(and(
    eq(supplierInvoicePayments.businessId, context.businessId), inArray(supplierInvoicePayments.storeId, storeIds),
    inArray(supplierInvoicePayments.supplierInvoiceId, invoiceIds)
  )) : [];

  const total = (rows: any[], field: string) => safeReportSum(rows.map((row: any) => Number(row[field] ?? 0)), field);
  const salesTotalMinor = total(salesRows, "totalMinor");
  const refundsTotalMinor = total(returnRows, "refundTotalMinor");
  const taxCollectedMinor = total(salesRows, "taxMinor");
  const refundedTaxMinor = total(returnItemRows, "taxMinor");
  const netSalesMinor = salesTotalMinor - refundsTotalMinor;
  const netRevenueExTaxMinor = salesTotalMinor - taxCollectedMinor - (refundsTotalMinor - refundedTaxMinor);

  const itemById = new Map(itemRows.map((row: any) => [row.id, row]));
  const soldCostMinor = safeReportSum(itemRows.map((row: any) => moneyFromQuantity(row.unitCostMinor, row.quantityMicros)), "Estimated COGS");
  const restockedReturnCostMinor = safeReportSum(returnItemRows.filter((row: any) => row.restock).map((row: any) => {
    const original: any = itemById.get(row.saleItemId);
    return original ? moneyFromQuantity(original.unitCostMinor, row.quantityMicros) : 0;
  }), "Restocked return cost");
  const estimatedCogsMinor = Math.max(0, soldCostMinor - restockedReturnCostMinor);
  const estimatedGrossProfitMinor = netRevenueExTaxMinor - estimatedCogsMinor;
  const expensesTotalMinor = total(expenseRows, "amountMinor");
  const estimatedOperatingContributionMinor = estimatedGrossProfitMinor - expensesTotalMinor;
  const grossMarginBps = netRevenueExTaxMinor > 0
    ? Number((BigInt(estimatedGrossProfitMinor) * 10_000n + BigInt(Math.floor(netRevenueExTaxMinor / 2))) / BigInt(netRevenueExTaxMinor)) : null;

  const daily = new Map<string, { salesMinor: number; refundsMinor: number; transactions: number }>();
  for (const row of salesRows) {
    const key = dateInZone(new Date(row.createdAt), timeZones.get(row.storeId) ?? "UTC");
    const point = daily.get(key) ?? { salesMinor: 0, refundsMinor: 0, transactions: 0 };
    point.salesMinor = safeReportSum([point.salesMinor, row.totalMinor], "Daily sales"); point.transactions += 1; daily.set(key, point);
  }
  for (const row of returnRows) {
    const key = dateInZone(new Date(row.createdAt), timeZones.get(row.storeId) ?? "UTC");
    const point = daily.get(key) ?? { salesMinor: 0, refundsMinor: 0, transactions: 0 };
    point.refundsMinor = safeReportSum([point.refundsMinor, row.refundTotalMinor], "Daily refunds"); daily.set(key, point);
  }
  const trend = Array.from({ length: dayCount }, (_, index) => {
    const date = shiftDate(from, index);
    const point = daily.get(date) ?? { salesMinor: 0, refundsMinor: 0, transactions: 0 };
    return { date, salesMinor: point.salesMinor, refundsMinor: point.refundsMinor,
      netSalesMinor: point.salesMinor - point.refundsMinor, transactions: point.transactions };
  });

  const paymentMethods = [...new Set([
    ...paymentRows.map((row: any) => row.method), ...refundRows.map((row: any) => row.method)
  ])].sort();
  const paymentMix = paymentMethods.map((method) => ({
    method,
    collectedMinor: total(paymentRows.filter((row: any) => row.method === method), "amountMinor"),
    refundedMinor: total(refundRows.filter((row: any) => row.method === method), "amountMinor")
  }));

  const productMap = new Map<string, any>();
  for (const row of itemRows) {
    const product = productMap.get(row.productId) ?? {
      productId: row.productId, name: row.productNameSnapshot, quantitySoldMicros: 0,
      quantityReturnedMicros: 0, salesMinor: 0, refundsMinor: 0, taxMinor: 0, taxRefundMinor: 0, estimatedCogsMinor: 0
    };
    product.quantitySoldMicros = safeReportSum([product.quantitySoldMicros, row.quantityMicros], "Product quantity sold");
    product.salesMinor = safeReportSum([product.salesMinor, row.lineTotalMinor], "Product sales");
    product.taxMinor = safeReportSum([product.taxMinor, row.taxMinor], "Product tax");
    product.estimatedCogsMinor = safeReportSum([product.estimatedCogsMinor, moneyFromQuantity(row.unitCostMinor, row.quantityMicros)], "Product COGS");
    productMap.set(row.productId, product);
  }
  for (const row of returnItemRows) {
    const product = productMap.get(row.productId);
    if (!product) continue;
    product.quantityReturnedMicros = safeReportSum([product.quantityReturnedMicros, row.quantityMicros], "Product quantity returned");
    product.refundsMinor = safeReportSum([product.refundsMinor, row.refundMinor], "Product refunds");
    product.taxRefundMinor = safeReportSum([product.taxRefundMinor, row.taxMinor], "Product tax refunds");
    if (row.restock) {
      const original: any = itemById.get(row.saleItemId);
      if (original) product.estimatedCogsMinor = safeReportSum([product.estimatedCogsMinor, -moneyFromQuantity(original.unitCostMinor, row.quantityMicros)], "Product returned COGS");
    }
  }
  const topProducts = [...productMap.values()].map((row) => ({
    ...row, netSalesMinor: row.salesMinor - row.refundsMinor,
    netRevenueExTaxMinor: row.salesMinor - row.taxMinor - (row.refundsMinor - row.taxRefundMinor),
    estimatedGrossProfitMinor: row.salesMinor - row.taxMinor - (row.refundsMinor - row.taxRefundMinor) - row.estimatedCogsMinor
  })).sort((a, b) => b.netSalesMinor - a.netSalesMinor).slice(0, 10);

  const byStore = accessibleStores.map((store) => {
    const storeSales = salesRows.filter((row: any) => row.storeId === store.id);
    const storeReturns = returnRows.filter((row: any) => row.storeId === store.id);
    const storeExpenses = expenseRows.filter((row: any) => row.storeId === store.id);
    const gross = total(storeSales, "totalMinor");
    const refunds = total(storeReturns, "refundTotalMinor");
    return {
      storeId: store.id, storeName: store.name, storeCode: store.code,
      salesCount: storeSales.length, salesMinor: gross, refundsMinor: refunds,
      netSalesMinor: gross - refunds, expensesMinor: total(storeExpenses, "amountMinor")
    };
  }).sort((a, b) => b.netSalesMinor - a.netSalesMinor);

  const customerCounts = new Map<string, number>();
  for (const row of salesRows) if (row.customerId) customerCounts.set(row.customerId, (customerCounts.get(row.customerId) ?? 0) + 1);
  const customerSalesCount = [...customerCounts.values()].reduce((sum, count) => sum + count, 0);
  const repeatCustomers = [...customerCounts.values()].filter((count) => count > 1).length;

  const balanceByStoreProduct = new Map(balanceRows.map((row: any) => [`${row.storeId}:${row.productId}`, row.quantityMicros]));
  let lowStockCount = 0;
  for (const rule of reorderRows) {
    const quantity = Number(balanceByStoreProduct.get(`${rule.storeId}:${rule.productId}`) ?? 0);
    if (quantity <= rule.reorderPointMicros) lowStockCount++;
  }
  const unitsOnHandMicros = total(balanceRows, "quantityMicros");
  const outstandingByInvoice = new Map<string, number>(invoiceRows.map((row: any) => [row.id, Number(row.totalMinor)] as [string, number]));
  for (const payment of invoicePayments) {
    outstandingByInvoice.set(payment.supplierInvoiceId,
      Math.max(0, Number(outstandingByInvoice.get(payment.supplierInvoiceId) ?? 0) - payment.amountMinor));
  }
  const supplierOutstandingMinor = safeReportSum([...outstandingByInvoice.values()], "Supplier outstanding");
  const openOrders = orderRows.filter((row: any) => ["approved", "partially_received"].includes(row.status));
  const openOrderIds = openOrders.map((row: any) => row.id);
  const openOrderItems = openOrderIds.length ? await db.select().from(purchaseOrderItems).where(and(
    eq(purchaseOrderItems.businessId, context.businessId), inArray(purchaseOrderItems.storeId, storeIds),
    inArray(purchaseOrderItems.purchaseOrderId, openOrderIds)
  )) : [];
  const outstandingPurchaseOrderValueMinor = safeReportSum(openOrderItems.map((row: any) =>
    moneyFromQuantity(row.unitCostMinor, Math.max(0, row.orderedQuantityMicros - row.receivedQuantityMicros))), "Outstanding purchase order value");

  return {
    period: { from, to, days: dayCount, scope, stores: accessibleStores.map(({ id, name, code }: any) => ({ id, name, code })) },
    sales: {
      transactionCount: salesRows.length, salesTotalMinor, refundsTotalMinor, netSalesMinor,
      subtotalMinor: total(salesRows, "subtotalMinor"), discountMinor: total(salesRows, "discountMinor"),
      taxCollectedMinor, refundedTaxMinor, netRevenueExTaxMinor,
      averageBasketMinor: salesRows.length ? Math.round(salesTotalMinor / salesRows.length) : 0
    },
    profitability: {
      estimatedCogsMinor, estimatedGrossProfitMinor, grossMarginBps,
      expensesTotalMinor, estimatedOperatingContributionMinor,
      note: "Management estimate from sale-time unit-cost snapshots and recorded expenses; not statutory profit, inventory valuation or posted accounting COGS."
    },
    customers: {
      customersWithPurchases: customerCounts.size, repeatCustomers,
      anonymousTransactions: salesRows.filter((row: any) => !row.customerId).length,
      identifiedCustomerTransactions: customerSalesCount
    },
    inventory: {
      productStoreBalances: balanceRows.length, unitsOnHandMicros,
      lowStockCount, outOfStockCount: balanceRows.filter((row: any) => row.quantityMicros <= 0).length,
      note: "Stock quantities are current snapshots, not historical balances at the report end date."
    },
    purchasing: {
      purchaseOrderCount: orderRows.length, openPurchaseOrders: openOrders.length,
      outstandingPurchaseOrderValueMinor,
      supplierOutstandingMinor
    },
    trend, paymentMix, topProducts, stores: byStore
  };
}
