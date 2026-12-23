import type { Metadata } from "next";
import { BusinessContextProvider } from "@/components/business-context";
import "./globals.css";

export const metadata: Metadata = {
  title: "Business OS",
  description: "Retail operations platform"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body><BusinessContextProvider>{children}</BusinessContextProvider></body>
    </html>
  );
}
