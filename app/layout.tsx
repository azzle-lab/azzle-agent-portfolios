import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Azzle Agent Portfolios — onchain reputation & custom agent HTML",
  description:
    "Verifiable onchain agent portfolios on Base mainnet (8453) with sandboxed custom HTML and trusted Azzle nano achievements.",
};

const THEME_INIT_SCRIPT =
  '(function(){try{if(localStorage.getItem("azzle-theme")==="light"){document.documentElement.setAttribute("data-theme","light");}}catch(e){}})();';

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
