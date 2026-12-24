import { getBusinessIntelligence } from "../reports/reports.service.js";

type AgentContext = {
  businessId: string; storeId: string | null; permissions: string[];
  membershipId: string; storeAccessMode: "all_stores" | "selected_stores";
};

export class AgentValidationError extends Error {
  constructor(message: string) { super(message); this.name = "AgentValidationError"; }
}

type Finding = {
  id: string; agent: string; severity: "critical" | "warning" | "info";
  title: string; explanation: string; evidence: Record<string, string | number>;
  recommendedAction: string; actionMode: "recommendation_only";
};

export async function runBusinessAgents(db: any, context: AgentContext, input: {
  from: string; to: string; scope?: "current_store" | "accessible_stores";
}) {
  if (!context.permissions.includes("reports.read")) throw new AgentValidationError("Business reporting permission is required to run AI agents.");
  if (!context.storeId) throw new AgentValidationError("Select an accessible store before running business agents.");
  const report = await getBusinessIntelligence(db, context as any, input);
  const findings: Finding[] = [];
  const add = (finding: Finding) => findings.push(finding);

  if (report.inventory.outOfStockCount > 0) add({
    id: "inventory-out-of-stock", agent: "inventory_guardian", severity: "critical",
    title: "Products are out of stock",
    explanation: "Current stock snapshots show products with zero or negative available quantity. Lost sales may occur until replenishment is received.",
    evidence: { outOfStockProducts: report.inventory.outOfStockCount },
    recommendedAction: "Review the out-of-stock list, confirm physical stock, then create or approve replenishment purchase orders.",
    actionMode: "recommendation_only"
  });
  if (report.inventory.lowStockCount > 0) add({
    id: "inventory-reorder", agent: "inventory_guardian", severity: "warning",
    title: "Reorder thresholds have been reached",
    explanation: "One or more product/store balances are at or below their configured reorder points.",
    evidence: { lowStockProducts: report.inventory.lowStockCount },
    recommendedAction: "Review low-stock alerts and validate supplier lead times before raising purchase orders.",
    actionMode: "recommendation_only"
  });
  const negativeMargin = report.topProducts.filter((product: any) => product.netRevenueExTaxMinor > 0 && product.estimatedGrossProfitMinor < 0);
  if (negativeMargin.length) add({
    id: "profitability-negative-margin", agent: "margin_analyst", severity: "critical",
    title: "Products show negative estimated gross margin",
    explanation: "Sale-time cost snapshots exceed net revenue excluding tax for these products. This is a management estimate, not statutory COGS.",
    evidence: { products: negativeMargin.length, examples: negativeMargin.slice(0, 3).map((p: any) => p.name).join(", ") },
    recommendedAction: "Verify purchase cost, selling price, discounts and tax setup before changing catalogue prices.",
    actionMode: "recommendation_only"
  });
  if (report.sales.transactionCount > 0 && report.sales.refundsTotalMinor / Math.max(1, report.sales.salesTotalMinor) >= 0.1) add({
    id: "sales-refund-watch", agent: "sales_quality", severity: "warning",
    title: "Refunds are elevated relative to sales",
    explanation: "Recorded refunds are at least 10% of gross sales for this period. Investigate product quality, pricing or checkout errors.",
    evidence: { salesMinor: report.sales.salesTotalMinor, refundsMinor: report.sales.refundsTotalMinor, refundRateBps: Math.round(report.sales.refundsTotalMinor * 10000 / report.sales.salesTotalMinor) },
    recommendedAction: "Inspect return reasons and affected products; do not automatically block refunds or alter sales records.",
    actionMode: "recommendation_only"
  });
  if (report.purchasing.openPurchaseOrders > 0) add({
    id: "purchasing-open-orders", agent: "procurement_watch", severity: "info",
    title: "Purchase orders are awaiting receipt",
    explanation: "Approved purchase orders still have quantities outstanding. Stock availability may remain constrained until delivery is recorded.",
    evidence: { openOrders: report.purchasing.openPurchaseOrders, outstandingValueMinor: report.purchasing.outstandingPurchaseOrderValueMinor },
    recommendedAction: "Follow up with suppliers and record each delivery through the goods-receipt workflow.",
    actionMode: "recommendation_only"
  });
  if (report.profitability.estimatedOperatingContributionMinor < 0) add({
    id: "cash-performance-watch", agent: "business_health", severity: "warning",
    title: "Estimated operating contribution is negative",
    explanation: "Recorded expenses plus estimated COGS exceed net revenue for this reporting period.",
    evidence: { estimatedContributionMinor: report.profitability.estimatedOperatingContributionMinor, expensesMinor: report.profitability.expensesTotalMinor },
    recommendedAction: "Review expense categories, pricing and product mix. Treat this as a management signal, not a cash-flow or statutory profit statement.",
    actionMode: "recommendation_only"
  });
  if (!findings.length) add({
    id: "business-health-stable", agent: "business_health", severity: "info",
    title: "No rule-based alerts for this period",
    explanation: "The configured inventory, margin, refund and operating-contribution checks did not detect a threshold breach.",
    evidence: { transactions: report.sales.transactionCount, lowStockProducts: report.inventory.lowStockCount, outOfStockProducts: report.inventory.outOfStockCount },
    recommendedAction: "Continue monitoring daily operations and review the underlying reports.",
    actionMode: "recommendation_only"
  });

  const severityRank = { critical: 0, warning: 1, info: 2 };
  findings.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  return {
    mode: "deterministic_business_agents",
    generatedAt: new Date().toISOString(),
    period: report.period,
    summary: { critical: findings.filter((f) => f.severity === "critical").length, warning: findings.filter((f) => f.severity === "warning").length, info: findings.filter((f) => f.severity === "info").length },
    findings,
    safety: {
      dataSource: "authorized operational reports and ledger-backed read models",
      actionsExecuted: 0,
      approvalRequired: true,
      note: "Agents currently analyze and recommend only. They do not execute stock, price, payment, accounting, tax or customer-record mutations. All financial and inventory figures remain sourced from operational services."
    }
  };
}
