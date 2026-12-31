import { PublicPage } from "@/components/public-page";

export default function HomePage() {
  return <PublicPage title="Kinbu — Business OS for modern retail" intro="Kinbu by TradiantQ is a connected retail Business OS for supermarkets, grocery stores and multi-store retailers. Run checkout, inventory, purchasing, finance, customer relationships, teams and business intelligence from one workspace." actions={[
    { label: "Create your account", href: "/signup", primary: true },
    { label: "View plans and pricing", href: "/pricing" }
  ]} sections={[
    { heading: "A complete retail operating workspace", paragraphs: ["Kinbu brings day-to-day retail operations into one connected system: POS checkout with split payments, product and barcode management, inventory movement, stock counts, supplier purchasing, customer records, accounting and store operations."] },
    { heading: "Fast checkout and flexible payments", paragraphs: ["Process counter sales with barcode and SKU lookup, discounts, tax calculation, cash, UPI, card and split tender. Record payment references, issue receipts and manage returns and voids with auditable transaction records."] },
    { heading: "Inventory and purchasing control", paragraphs: ["Import product catalogues in bulk from CSV, normalize common unit aliases, validate rows and bring opening stock into the inventory ledger. Track stock counts, adjustments, transfers, low-stock levels, purchase orders, goods receipts, supplier invoices and GRNI (goods received not invoiced)."] },
    { heading: "Connected finance and customer management", paragraphs: ["Kinbu includes double-entry accounting workflows, general ledger, trial balance, Profit & Loss and Balance Sheet reporting, alongside customer relationship management, staff roles and permission-based access control."] },
    { heading: "Business intelligence with AI support", paragraphs: ["Review sales, stock, purchasing and financial performance through operational reports and AI business insights. AI-generated analysis is decision support; your approved transactions and accounting records remain the source of truth."] },
    { heading: "Built for each retailer", paragraphs: ["Business owners manage their own stores, staff, permissions and operational data. Tenant boundaries keep each retailer's workspace separate. Plan entitlements govern the available capacity and features."] },
    { heading: "Retail payments and Kinbu subscriptions are separate", paragraphs: ["Retail customer sales settle directly to each retailer's own merchant/bank account through that retailer's payment arrangements. TradiantQ collects only Kinbu software subscription fees; it does not collect or settle a retailer's shopper sales proceeds."] },
    { heading: "Start operating with Kinbu", paragraphs: ["Create an account, set up your business and stores, choose a subscription plan, import products and opening stock, and invite your team."] }
  ]} />;
}
