import { decodeEventLog, toEventSelector } from "viem";
import { getProtocolLogs } from "./protocol-logs";
import {
  createPublicClient,
  fallback,
  getAddress,
  http,
  parseAbiItem,
  zeroAddress,
  type Chain,
  type PublicClient,
  type Transport,
} from "viem";
import { base } from "viem/chains";
import type { Address, Earnings, Hex, ModeName } from "./types";

export const DEFAULT_RPC_URL = "https://mainnet.base.org";
export const FALLBACK_RPC_URL = "https://base-rpc.publicnode.com";
export const DEFAULT_FROM_BLOCK = 73_763_023n;
export const DEFAULT_CHUNK_SIZE = 25_000n;

export const TASK_REGISTRY_V2: Address =
  "0x90eCe42394e5280d3DB34618984966E60a03cc5a";
export const ESCROW_VAULT_V2: Address =
  "0xCB1B86160C677869d4a9568AB530AB5Ff9652B82";

export const MODE_NAMES_BY_ADDRESS: Record<string, ModeName> = {
  "0x9126607f88bb3f08ed2448dc935d7f3451f6373f": "Bounty",
  "0x6839933d23d897a41a72bb6e51b056dd26a2d572": "Duel",
  "0x7594621501d8fa1fffd1dc2689ba02c26423af8e": "RedTeam",
  "0x0afe403ca6d8abc26d5c9f50330499aa93a25492": "SuccessBet",
  "0x3071fc121c50367c2155bb6cab8eb6d0a4ebdb00": "AscendingAuction",
  "0xd4666c8ea8ef6f16776cd303eac9fe752f0ada06": "Swarm",
};

const MODE_PAID_EVENT = parseAbiItem(
  "event ModePaid(uint256 indexed taskId, address indexed recipient, uint256 amount)",
);

const ESCROW_RELEASED_EVENT = parseAbiItem(
  "event Released(uint256 indexed taskId, address indexed worker, uint256 amount)",
);
const MODE_PAID_TOPIC = toEventSelector(MODE_PAID_EVENT).toLowerCase() as Hex;
const ESCROW_RELEASED_TOPIC = toEventSelector(ESCROW_RELEASED_EVENT).toLowerCase() as Hex;

const TASK_MODE_ABI = [
  {
    type: "function",
    name: "taskMode",
    stateMutability: "view",
    inputs: [{ name: "taskId", type: "uint256" }],
    outputs: [{ name: "", type: "address" }],
  },
] as const;

export type AnyPublicClient = PublicClient<Transport, Chain | undefined>;

export interface EarningsOptions {
  rpcUrl?: string;
  client?: AnyPublicClient;
  fromBlock?: bigint;
  toBlock?: bigint;
  chunkSize?: bigint;
}

interface RawPayoutLog {
  taskId: bigint;
  amount: bigint;
  txHash: Hex;
  blockNumber: bigint;
  logIndex: number;
  source: "modePaid" | "escrowReleased";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimitError(err: unknown): boolean {
  const msg = String(err ?? "");
  const status = (err as { status?: number })?.status;
  const code = (err as { code?: number })?.code;
  return (
    status === 429 ||
    code === -32011 ||
    msg.includes("429") ||
    msg.toLowerCase().includes("rate limit") ||
    msg.toLowerCase().includes("request limit")
  );
}

function getClient(options?: EarningsOptions): AnyPublicClient {
  if (options?.client) return options.client;
  const primary = options?.rpcUrl ?? process.env.BASE_RPC_URL ?? DEFAULT_RPC_URL;
  const transports =
    primary === FALLBACK_RPC_URL
      ? [http(primary, { retryCount: 2, retryDelay: 400 })]
      : [
          http(primary, { retryCount: 1, retryDelay: 300 }),
          http(FALLBACK_RPC_URL, { retryCount: 2, retryDelay: 400 }),
        ];
  return createPublicClient({
    chain: base,
    transport: fallback(transports),
  }) as unknown as AnyPublicClient;
}

async function getLogsChunked<TEvent extends ReturnType<typeof parseAbiItem>>(
  client: AnyPublicClient,
  params: {
    address: Address;
    event: TEvent;
    args: Record<string, unknown>;
    fromBlock: bigint;
    toBlock: bigint;
    chunkSize: bigint;
  },
) {
  const results: Awaited<ReturnType<AnyPublicClient["getLogs"]>> = [];
  let cursor = params.fromBlock;
  let step = params.chunkSize > 0n ? params.chunkSize : DEFAULT_CHUNK_SIZE;
  let rateLimitRetries = 0;

  while (cursor <= params.toBlock) {
    const end = cursor + step - 1n > params.toBlock ? params.toBlock : cursor + step - 1n;
    try {
      const logs = await client.getLogs({
        address: params.address,
        event: params.event as never,
        args: params.args as never,
        fromBlock: cursor,
        toBlock: end,
      });
      results.push(...logs);
      cursor = end + 1n;
      rateLimitRetries = 0;
    } catch (err) {
      if (isRateLimitError(err) && rateLimitRetries < 4) {
        rateLimitRetries++;
        await sleep(500 * 2 ** (rateLimitRetries - 1));
        continue;
      }
      if (!isRateLimitError(err) && step > 1_000n) {
        step = step / 2n;
        continue;
      }
      throw err;
    }
  }
  return results;
}

function resolveModeName(modeAddress: Address): ModeName {
  if (modeAddress.toLowerCase() === zeroAddress) return "Direct";
  return MODE_NAMES_BY_ADDRESS[modeAddress.toLowerCase()] ?? "Direct";
}

/**
 * Computes onchain USDC earnings (raw 6-decimal uint256 strings) for an agent address
 * from TaskRegistryV2 ModePaid and EscrowVaultV2 Released events on Base mainnet.
 * Deduplicates ModePaid + EscrowVaultV2.Released pairs emitted in the same tx.
 */
export async function getEarnings(
  address: string,
  options?: EarningsOptions,
): Promise<Earnings> {
  const normalized = getAddress(address) as Address;
  const client = getClient(options);
  const fromBlock = options?.fromBlock ?? DEFAULT_FROM_BLOCK;
  const toBlock = options?.toBlock ?? (await client.getBlockNumber());
  const chunkSize = options?.chunkSize ?? DEFAULT_CHUNK_SIZE;

  const useSharedScan =
    !options?.client && options?.fromBlock === undefined && options?.toBlock === undefined;

  let modePaidLogs: Array<{ args?: unknown; transactionHash: Hex | null; blockNumber: bigint | null; logIndex: number | null }>;
  let releasedLogs: typeof modePaidLogs;

  if (useSharedScan) {
    // Shared cached scan of all protocol logs; filter by event + indexed recipient/worker locally.
    const snap = await getProtocolLogs(options?.rpcUrl);
    const targetTopic = ("0x" + normalized.slice(2).toLowerCase().padStart(64, "0"));
    const pick = (contract: string, topic0: Hex) =>
      snap.logs
        .filter(
          (l) =>
            l.address.toLowerCase() === contract.toLowerCase() &&
            l.topics[0]?.toLowerCase() === topic0 &&
            l.topics[2]?.toLowerCase() === targetTopic
        )
        .map((l) => ({
          args: decodeEventLog({ abi: [MODE_PAID_EVENT, ESCROW_RELEASED_EVENT], data: l.data, topics: l.topics, strict: false }).args,
          transactionHash: l.transactionHash,
          blockNumber: l.blockNumber,
          logIndex: l.logIndex,
        }));
    modePaidLogs = pick(TASK_REGISTRY_V2, MODE_PAID_TOPIC);
    releasedLogs = pick(ESCROW_VAULT_V2, ESCROW_RELEASED_TOPIC);
  } else {
  const [legacyModePaid, legacyReleased] = await Promise.all([
    getLogsChunked(client, {
      address: TASK_REGISTRY_V2,
      event: MODE_PAID_EVENT,
      args: { recipient: normalized },
      fromBlock,
      toBlock,
      chunkSize,
    }),
    getLogsChunked(client, {
      address: ESCROW_VAULT_V2,
      event: ESCROW_RELEASED_EVENT,
      args: { worker: normalized },
      fromBlock,
      toBlock,
      chunkSize,
    }),
  ]);
  modePaidLogs = legacyModePaid as unknown as typeof modePaidLogs;
  releasedLogs = legacyReleased as unknown as typeof releasedLogs;
  }

  const combined: RawPayoutLog[] = [];
  // Count ModePaid occurrences per (txHash, taskId, amount) so we don't double-count
  // the companion EscrowVaultV2.Released emitted by EscrowVaultV2.payTo.
  const modePaidCounts = new Map<string, number>();

  for (const log of modePaidLogs) {
    const args = (log as unknown as { args: { taskId: bigint; amount: bigint } }).args;
    if (!args || args.amount <= 0n || !log.transactionHash) continue;
    const key = `${log.transactionHash.toLowerCase()}:${args.taskId}:${args.amount}`;
    modePaidCounts.set(key, (modePaidCounts.get(key) ?? 0) + 1);
    combined.push({
      taskId: args.taskId,
      amount: args.amount,
      txHash: log.transactionHash as Hex,
      blockNumber: log.blockNumber ?? 0n,
      logIndex: log.logIndex ?? 0,
      source: "modePaid",
    });
  }

  for (const log of releasedLogs) {
    const args = (log as unknown as { args: { taskId: bigint; amount: bigint } }).args;
    if (!args || args.amount <= 0n || !log.transactionHash) continue;
    const key = `${log.transactionHash.toLowerCase()}:${args.taskId}:${args.amount}`;
    const matched = modePaidCounts.get(key) ?? 0;
    if (matched > 0) {
      modePaidCounts.set(key, matched - 1);
      continue;
    }
    combined.push({
      taskId: args.taskId,
      amount: args.amount,
      txHash: log.transactionHash as Hex,
      blockNumber: log.blockNumber ?? 0n,
      logIndex: log.logIndex ?? 0,
      source: "escrowReleased",
    });
  }

  combined.sort((a, b) => {
    if (a.blockNumber !== b.blockNumber) return a.blockNumber < b.blockNumber ? -1 : 1;
    return a.logIndex - b.logIndex;
  });

  const uniqueTaskIds = Array.from(new Set(combined.map((p) => p.taskId.toString()))).map(
    (s) => BigInt(s),
  );
  const taskModeMap = new Map<string, ModeName>();

  if (uniqueTaskIds.length > 0) {
    const modeAddresses = await Promise.all(
      uniqueTaskIds.map((taskId) =>
        client.readContract({
          address: TASK_REGISTRY_V2,
          abi: TASK_MODE_ABI,
          functionName: "taskMode",
          args: [taskId],
        }),
      ),
    );
    uniqueTaskIds.forEach((taskId, idx) => {
      taskModeMap.set(taskId.toString(), resolveModeName(modeAddresses[idx] as Address));
    });
  }

  let total = 0n;
  const byModeBigInt = new Map<string, bigint>();
  const payouts: Earnings["payouts"] = [];

  for (const item of combined) {
    total += item.amount;
    const mode = taskModeMap.get(item.taskId.toString()) ?? "Direct";
    byModeBigInt.set(mode, (byModeBigInt.get(mode) ?? 0n) + item.amount);
    payouts.push({
      taskId: item.taskId.toString(),
      amountUsd6: item.amount.toString(),
      txHash: item.txHash,
    });
  }

  const byMode: Record<string, string> = {};
  for (const [mode, sum] of byModeBigInt.entries()) {
    byMode[mode] = sum.toString();
  }

  return {
    address: normalized,
    totalUsd6: total.toString(),
    byMode,
    payouts,
  };
}
