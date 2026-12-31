import type { Metadata } from "next";
import Link from "next/link";
import { PublicPage } from "@/components/public-page";
import { NewYearPromoBanner, NewYearPromoTag } from "@/components/new-year-promo";

export const metadata: Metadata = { title: "Kinbu Pricing — Starter, Growth and Scale Plans", alternates: { canonical: "/pricing" } };

const plans = [
  { name: "Starter", price: "₹5,988", period: "/ year", detail: "12 paid months + 13 months access. Effective ₹499/month. No free trial.", stores: "1", staff: "5", products: "2,000", accounting: false, ai: false, popular: false, bullets: ["Single-store retail operations", "POS, inventory and purchasing", "Annual billing · no trial"] },
  { name: "Growth", price: "₹1,499", period: "/ month", detail: "One-time 14-day free trial for eligible new businesses.", stores: "5", staff: "25", products: "20,000", accounting: true, ai: true, popular: true, bullets: ["Multi-store operations", "Accounting and AI insights", "14-day eligible one-time trial"] },
  { name: "Scale", price: "₹3,999", period: "/ month", detail: "Higher operational capacity with expanded limits.", stores: "Unlimited", staff: "Unlimited", products: "Unlimited", accounting: true, ai: true, popular: false, bullets: ["Expanded business capacity", "Accounting and AI insights", "Priority support entitlement"] }
];
const rows = [
  ["Stores", "stores"], ["Staff accounts", "staff"], ["Active products", "products"],
  ["POS checkout & split tender", "all"], ["CSV bulk import", "all"], ["Inventory & stock counts", "all"],
  ["Purchasing & GRNI", "all"], ["Customer CRM", "all"], ["Double-entry accounting, P&L & Balance Sheet", "accounting"], ["AI business insights", "ai"]
] as const;
const faqs = [
  ["Do retail customer payments go to TradiantQ?", "No. Retail customer sales settle directly to each retailer's own merchant/bank account through the retailer's payment arrangements. TradiantQ collects only Kinbu SaaS subscription fees."],
  ["Can I migrate products from Excel or CSV?", "Yes. Kinbu supports CSV bulk import for product catalogues, including opening-stock data. Review the validation results before confirming an import."],
  ["Who is eligible for the Growth trial?", "Eligible new businesses may receive a one-time 14-day Growth trial. Trial eligibility is checked per business; a business that has already used its introductory trial is not eligible for another."],
  ["What happens if I cancel my subscription?", "Cancellation stops future renewals. For a voluntary change-of-mind cancellation within 7 days of the initial purchase, 80% of the subscription amount paid is refundable and 20% is retained for gateway, onboarding, applicable processing and tax costs. After 7 days, the active billing term is non-refundable, except for duplicate, unauthorised or failed-service charges or where law requires otherwise."],
  ["Are taxes included in the displayed prices?", "Applicable taxes are calculated and shown at checkout before you confirm payment. All listed plan prices are in INR."]
];

export default function PricingPage() {
  return <PublicPage eyebrow="KINBU PLANS" title="Pricing that grows with your operation" intro="Choose a Kinbu Business OS plan for your retail business. All prices are in Indian Rupees (INR); applicable taxes are shown at checkout." actions={[{ label: "Create an account", href: "/signup", primary: true }, { label: "Sign in", href: "/login" }]} sections={[]}>
    <div className="pricing-wrap">
      <NewYearPromoBanner />
      <div className="pricing-cards">{plans.map(plan => <article className={`pricing-card ${plan.popular ? "popular" : ""}`} key={plan.name}>
        {plan.popular && <span className="pricing-badge">MOST POPULAR</span>}
        <h2>{plan.name}</h2>{plan.name === "Scale" && <NewYearPromoTag />}<div className="price">{plan.price}<small>{plan.period}</small></div><p>{plan.detail}</p>
        <ul>{plan.bullets.map(item => <li key={item}>{item}</li>)}</ul><Link href="/signup">Choose {plan.name}</Link>
      </article>)}</div>
      <section className="public-section-wrap" style={{width:"100%",padding:"64px 0 0"}}>
        <div className="public-section-head"><div className="public-eyebrow">PLAN ENTITLEMENTS</div><h2>Compare what’s included</h2><p>Capacity limits and feature availability reflect the current Kinbu plan configuration.</p></div>
        <div className="comparison-scroll"><table className="comparison-table"><thead><tr><th>Capability</th>{plans.map(plan => <th key={plan.name}>{plan.name}</th>)}</tr></thead><tbody>{rows.map(([label,key]) => <tr key={label}><td>{label}</td>{plans.map(plan => { const value = key === "stores" ? plan.stores : key === "staff" ? plan.staff : key === "products" ? plan.products : key === "accounting" ? plan.accounting : key === "ai" ? plan.ai : true; return <td key={plan.name}>{typeof value === "boolean" ? <span className={value ? "included" : "not-included"}>{value ? "✓" : "—"}</span> : value}</td>; })}</tr>)}</tbody></table></div>
        <p className="limit-note">Store, staff and product capacities are plan-enforced. Starter: 1 store / 5 staff / 2,000 products; Growth: 5 stores / 25 staff / 20,000 products; Scale: no configured cap for these three resources. Core feature flags include POS, inventory, purchasing, sales and reports on all plans; accounting and AI insights are enabled on Growth and Scale.</p>
      </section>
      <section className="public-section-wrap" style={{width:"100%",padding:"54px 0 0"}}>
        <div className="public-section-head"><div className="public-eyebrow">GOOD TO KNOW</div><h2>Frequently asked questions</h2></div>
        <div className="faq-list">{faqs.map(([question,answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
      </section>
    </div>
  </PublicPage>;
}
