import type { Metadata } from "next";
import { PublicPage } from "@/components/public-page";

export const metadata: Metadata = { title: "Contact Kinbu — TradiantQ Support", alternates: { canonical: "/contact" } };

export default function ContactPage() {
  return <PublicPage title="Contact Kinbu support" intro="Contact TradiantQ for Kinbu product enquiries, account assistance, subscription billing and privacy requests." sections={[
    { heading: "Customer support", paragraphs: ["Email: info.tradiantq@gmail.com", "Support hours: Monday to Saturday, 10:00 AM – 6:00 PM IST."] },
    { heading: "Registered business address", paragraphs: ["TradiantQ (sole proprietorship unit)", "Udyam Registration Number: UDYAM-BR-26-0019338", "NIC Code: 62011 — Computer programming/SaaS services", "B-404, Kashyap Brahma Complex, Kothwan, Patna - 801503, Bihar, India."] },
    { heading: "Billing and payment queries", paragraphs: ["For Kinbu subscription payments, include your business name, account email, invoice number and payment reference. Never send card numbers, CVV, UPI PINs, passwords or authentication codes by email.", "Retail shopper purchases and refunds are handled by the retailer that sold the goods and the retailer's own merchant/payment provider. TradiantQ collects only Kinbu SaaS subscription fees."] }
  ]} />;
}
