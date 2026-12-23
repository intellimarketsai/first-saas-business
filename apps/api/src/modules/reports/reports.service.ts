import { and, eq, gte, inArray, lte } from "drizzle-orm";
import {
  cashDrawerEvents, expenses, saleItems, salePayments, saleRefunds,
  saleReturnItems, saleReturns, sales, storeDaySessions, stores
} from "../../db/schema.js";
import { assertPermission } from "../business/business.service.js";
import type { RetailBusinessContext } from "../inventory/inventory.service.js";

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
const sum = (rows: Array<Record<string, any>>, field: string) =>
  rows.reduce((total, row) => total + Number(row[field] ?? 0), 0);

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
      .reduce((total: number, row: { amountMinor: number }) => total + row.amountMinor, 0)
  }));
  const expenseBreakdown = [...new Set(expenseRows.map((row: { category: string }) => row.category))].map((category) => ({
    category, amountMinor: expenseRows.filter((row: { category: string }) => row.category === category)
      .reduce((total: number, row: { amountMinor: number }) => total + row.amountMinor, 0)
  }));
  const productIds = [...new Set(itemRows.map((row: { productId: string }) => row.productId))];
  const topProducts = productIds.map((productId) => {
    const sold = itemRows.filter((row: { productId: string }) => row.productId === productId);
    const returned = returnItemRows.filter((row: { productId: string }) => row.productId === productId);
    return {
      productId, name: sold[0]?.productNameSnapshot ?? productId,
      quantitySoldMicros: sold.reduce((total: number, row: { quantityMicros: number }) => total + row.quantityMicros, 0),
      quantityReturnedMicros: returned.reduce((total: number, row: { quantityMicros: number }) => total + row.quantityMicros, 0),
      salesMinor: sold.reduce((total: number, row: { lineTotalMinor: number }) => total + row.lineTotalMinor, 0),
      refundsMinor: returned.reduce((total: number, row: { refundMinor: number }) => total + row.refundMinor, 0)
    };
  }).sort((a, b) => b.quantitySoldMicros - a.quantitySoldMicros).slice(0, 10);
  const expectedCashMinor = drawerRows.reduce((total: number, row: { amountDeltaMinor: number }) => total + row.amountDeltaMinor, 0);
  const cashSalesMinor = paymentRows.filter((row: { method: string }) => row.method === "cash")
    .reduce((total: number, row: { amountMinor: number }) => total + row.amountMinor, 0);
  const cashRefundsMinor = refundRows.filter((row: { method: string }) => row.method === "cash")
    .reduce((total: number, row: { amountMinor: number }) => total + row.amountMinor, 0);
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
