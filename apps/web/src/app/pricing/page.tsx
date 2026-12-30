import Link from "next/link";
import type { Metadata } from "next";
import { PublicPage } from "@/components/public-page";

export const metadata: Metadata = { title: "Kinbu Pricing — Starter, Growth and Scale Plans", alternates: { canonical: "/pricing" } };

export default function PricingPage() {
  return <PublicPage title="Kinbu pricing — clear INR subscriptions" intro="Choose the Kinbu Business OS plan that matches your retail operation. All prices are in Indian Rupees (INR); applicable taxes are shown at checkout." actions={[
    { label: "Create an account", href: "/signup", primary: true },
    { label: "Sign in", href: "/login" }
  ]} sections={[
    { heading: "Starter — ₹5,988/year", paragraphs: ["Starter is billed annually at ₹5,988. This covers 12 paid months and includes 13 months of access. The effective price is ₹499 per paid month. Starter has no free trial."] },
    { heading: "Growth — ₹1,499/month", paragraphs: ["Growth is billed monthly at ₹1,499. Eligible new businesses may receive a one-time 14-day free trial per business. Trial eligibility and the trial end date are shown in the account billing area."] },
    { heading: "Scale — ₹3,999/month", paragraphs: ["Scale is billed monthly at ₹3,999 and is designed for retailers requiring higher operational capacity across stores, team members and product catalogues."] },
    { heading: "Product capabilities", paragraphs: ["Kinbu includes live retail workflows across POS checkout, split payments, product and barcode catalogue, CSV bulk import with opening stock, inventory ledger and stock counts, supplier purchasing and GRNI, CRM, staff RBAC, double-entry accounting, P&L, Balance Sheet, reports and AI business insights."], bullets: ["Plan limits determine store, staff and product capacity.", "Role-based permissions control access to business functions.", "Hardware and third-party provider charges, where applicable, may be separate.", "Applicable taxes are calculated and displayed at checkout before payment confirmation."] },
    { heading: "Subscription billing and retail payment separation", paragraphs: ["Kinbu subscription fees are collected by TradiantQ through the subscription checkout shown in your account. Retail customer sales settle directly to each retailer's own merchant/bank account through the retailer's selected payment provider. Only Kinbu SaaS subscription fees are collected by TradiantQ; TradiantQ does not collect or settle shopper payments for retailer sales."] },
    { heading: "Billing terms", paragraphs: ["The selected plan, billing interval, renewal terms, payable amount and applicable taxes are displayed before you confirm a subscription payment. Growth trial eligibility is limited to one trial per eligible new business. Cancellation and refund terms are set out in the Refund & Cancellation Policy."] },
    { heading: "Get started", paragraphs: ["Create your Kinbu account to set up a business workspace and select a plan. For questions, contact info.tradiantq@gmail.com."] }
  ]} />;
}
