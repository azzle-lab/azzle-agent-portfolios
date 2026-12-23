import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Azzle Nano Agent Portfolios",
  description: "Onchain agent portfolios for Azzle nano on Base mainnet (8453)",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
