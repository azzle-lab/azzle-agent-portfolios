import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { CUSTOM_PORTFOLIO_CSP, loadCustomPortfolio } from "@/lib/custom-portfolios";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ address: string }> }
) {
  const { address } = await context.params;
  if (!isAddress(address)) {
    return NextResponse.json({ error: "Invalid EVM address" }, { status: 400 });
  }

  const loaded = await loadCustomPortfolio(address);
  if (!loaded) {
    return NextResponse.json(
      { error: "No custom HTML portfolio published for this agent" },
      { status: 404 }
    );
  }

  return new NextResponse(loaded.sanitizedHtml, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `sandbox; ${CUSTOM_PORTFOLIO_CSP}; frame-ancestors 'self'`,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Portfolio-SHA256": loaded.meta.htmlSha256,
      "Cache-Control": "public, max-age=60",
    },
  });
}
