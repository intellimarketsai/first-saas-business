import Link from "next/link";
import { PublicPage } from "@/components/public-page";

export default function HomePage() {
  return <PublicPage title="Run your retail business from one workspace" intro="AI-BOS brings billing, products, inventory, purchasing, customers, finance, staff and business insights together for independent retailers and growing store groups." sections={[
    { heading: "Retail operations, connected", paragraphs: ["Manage point-of-sale checkout, product catalogue, stock movements, purchase orders, suppliers, customer history and store operations from one business workspace."] },
    { heading: "Know what is happening in your stores", paragraphs: ["Use operational reports and decision-support insights to understand sales trends, low stock, procurement activity and business performance. AI insights are recommendations; your transactional records remain the source of truth."] },
    { heading: "Designed around each business", paragraphs: ["Business owners control their stores, team roles and access. Plan entitlements determine available capacity and features. Each retailer uses its own payment arrangements for shopper transactions; AI-BOS subscription billing remains separate."] },
    { heading: "Start with your store", paragraphs: ["Create an account, register your business, choose a plan and follow the guided setup process to add products, opening stock and staff. Some activation and payment steps are currently assisted."] }
  ]} />;
}
