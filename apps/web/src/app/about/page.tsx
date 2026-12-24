import { PublicPage } from "@/components/public-page";

export default function AboutPage() {
  return <PublicPage title="About AI-BOS" intro="AI-BOS is being built as a business operating system for independent retailers and multi-store businesses." sections={[
    { heading: "Our purpose", paragraphs: ["Retailers often work across disconnected billing, inventory, purchasing, staff and reporting tools. AI-BOS aims to bring these workflows into one operational workspace, with consistent business and store-level records."] },
    { heading: "What the platform is designed to support", paragraphs: ["The product roadmap brings together point of sale, product catalogue, inventory control, purchasing, customer records, finance workflows, team permissions, business reporting and decision-support insights."] },
    { heading: "How we approach business data", paragraphs: ["Operational records such as stock movements, sales and accounting entries must be controlled by application rules and auditable workflows. AI-generated insights are decision support; they are not a replacement for source records, professional accounting advice or statutory tax systems."] },
    { heading: "Company information", paragraphs: ["The legal operating entity, registered office, leadership and formal company details will be published once verified. The AI-BOS product name should not be interpreted as the name of a registered legal entity."] }
  ]} />;
}
