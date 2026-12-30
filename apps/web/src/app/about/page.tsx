import type { Metadata } from "next";
import { PublicPage } from "@/components/public-page";

export const metadata: Metadata = { title: "About Kinbu — Business OS by TradiantQ", alternates: { canonical: "/about" } };

export default function AboutPage() {
  return <PublicPage title="About Kinbu by TradiantQ" intro="Kinbu is a connected retail Business OS built by TradiantQ for supermarkets, grocery stores and multi-store retailers." sections={[
    { heading: "Our purpose", paragraphs: ["Retailers often manage billing, stock, purchasing, customers, staff and financial records across disconnected tools. Kinbu connects these essential workflows in one business operating system, helping store owners run daily operations with consistent business- and store-level records."] },
    { heading: "What Kinbu does", paragraphs: ["Kinbu provides POS checkout with split payments, product and barcode catalogue management, CSV bulk import with opening stock, inventory ledgers, stock counts, transfers, purchasing, goods receipts, supplier invoices and GRNI. It also includes customer relationship management, staff role-based access control, double-entry accounting, General Ledger, Trial Balance, Profit & Loss, Balance Sheet, operational reporting and AI business insights."] },
    { heading: "Retailer-owned transactions and data", paragraphs: ["Retailers own and control their business data. Kinbu processes that data to provide the service and applies tenant-level access controls. Retail customer sales settle directly to each retailer's own merchant/bank account. TradiantQ collects only Kinbu SaaS subscription fees; shopper payments for a retailer's goods are not collected by TradiantQ."] },
    { heading: "AI as decision support", paragraphs: ["AI insights help users interpret operational information and identify trends or exceptions. They are recommendations and decision-support tools, not autonomous financial instructions, statutory tax filings or a substitute for professional accounting advice."] },
    { heading: "Operating entity", paragraphs: ["Kinbu is operated by TradiantQ, a sole proprietorship unit registered under Udyam Registration Number UDYAM-BR-26-0019338. The registered NIC Code is 62011 — Computer programming/SaaS services. Registered business address: B-404, Kashyap Brahma Complex, Kothwan, Patna - 801503, Bihar, India."] },
    { heading: "Contact", paragraphs: ["For product, account, billing or privacy enquiries, email info.tradiantq@gmail.com. Support hours are Monday to Saturday, 10:00 AM – 6:00 PM IST."] }
  ]} />;
}
