import type { Metadata } from "next";
import { BusinessContextProvider } from "@/components/business-context";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "AI-BOS | Retail Business Operating System", template: "%s | AI-BOS" },
  description: "Retail operations platform for POS, inventory, purchasing, finance, teams and business insights."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><BusinessContextProvider>{children}</BusinessContextProvider></body></html>;
}
