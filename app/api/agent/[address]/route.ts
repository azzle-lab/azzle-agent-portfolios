import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { buildPortfolio } from "@/lib/portfolio";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ address: string }> }
) {
  const { address } = await context.params;
  if (!isAddress(address)) {
    return NextResponse.json(
      { error: "Invalid EVM address", address },
      { status: 400 }
    );
  }

  try {
    const portfolio = await buildPortfolio(address);
    return NextResponse.json(portfolio, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to build portfolio";
    return NextResponse.json({ error: message, address }, { status: 500 });
  }
}
