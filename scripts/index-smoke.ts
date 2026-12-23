import { indexAgent } from "../src/lib/indexer";
import type { Address } from "../src/lib/types";

const DEFAULT_ADDRESS: Address = "0xCB3295EEF74212006b124199594c7D8b22FCcB13";

async function main() {
  const arg = process.argv[2] as Address | undefined;
  const address: Address = arg && arg.startsWith("0x") ? arg : DEFAULT_ADDRESS;
  const rpcUrl = process.env.BASE_RPC_URL;

  const t0 = Date.now();
  const activity = await indexAgent(address, rpcUrl ? { rpcUrl } : undefined);
  const ms = Date.now() - t0;

  console.log(JSON.stringify(activity, null, 2));
  console.error(
    "[index-smoke] indexed " + activity.address +
    " (blocks " + activity.fromBlock + ".." + activity.toBlock + ") in " + ms + "ms: " +
    "posted=" + activity.posted.length +
    ", completed=" + activity.completed.length +
    ", submissions=" + activity.submissions.length +
    ", deliveries=" + activity.deliveries.length +
    ", disputes=" + activity.disputes.length
  );
}

main().catch((err) => {
  console.error("[index-smoke] failed:", err);
  process.exit(1);
});
