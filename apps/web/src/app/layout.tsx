import type { Metadata } from "next";
import { BusinessContextProvider } from "@/components/business-context";
import { ReferralAttributionCapture } from "@/components/referral-attribution";
import "./globals.css";

const siteUrl = "https://kinbu.tradiantq.com";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "Kinbu — Business OS by TradiantQ", template: "%s | Kinbu by TradiantQ" },
  description: "Kinbu by TradiantQ is a connected retail Business OS for POS checkout, inventory, purchasing, accounting, CRM, teams and AI business insights.",
  alternates: { canonical: siteUrl },
  openGraph: {
    type: "website",
    url: siteUrl,
    siteName: "Kinbu by TradiantQ",
    title: "Kinbu — Business OS by TradiantQ",
    description: "A connected retail Business OS for supermarkets, grocery stores and multi-store retailers."
  },
  applicationName: "Kinbu — Business OS"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><ReferralAttributionCapture /><BusinessContextProvider>{children}</BusinessContextProvider></body></html>;
}
