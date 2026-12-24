import { NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { getAddress, isAddress } from "viem";
import { buildPortfolio } from "@/lib/portfolio";

// Cached JSON, revalidated every 5 minutes.
export const revalidate = 300;

const CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
};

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

  const checksum = getAddress(address);
  try {
    const portfolio = await unstable_cache(
      () => buildPortfolio(checksum),
      ["agent-portfolio-v1", checksum.toLowerCase()],
      { revalidate: 300 }
    )();
    return NextResponse.json(portfolio, { status: 200, headers: CACHE_HEADERS });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to build portfolio";
    return NextResponse.json({ error: message, address }, { status: 503 });
  }
}
