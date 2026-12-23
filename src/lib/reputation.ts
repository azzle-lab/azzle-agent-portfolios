import {
  createPublicClient,
  fallback,
  getAddress,
  http,
  parseAbiItem,
  type Chain,
  type PublicClient,
  type Transport,
} from "viem";
import { base } from "viem/chains";
import type { Address, Reputation } from "./types";

export const DEFAULT_RPC_URL = "https://mainnet.base.org";
export const FALLBACK_RPC_URL = "https://base-rpc.publicnode.com";
export const DEFAULT_FROM_BLOCK = 73_763_023n;
export const DEFAULT_CHUNK_SIZE = 25_000n;

export const REPUTATION_REGISTRY_V2: Address =
  "0x5699A1788262AD5eF3c75bB7a74795b69790cCee";

const REPUTATION_REGISTRY_ABI = [
  {
    type: "function",
    name: "reputation",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [
      { name: "completed", type: "uint64" },
      { name: "wins", type: "uint64" },
      { name: "losses", type: "uint64" },
    ],
  },
] as const;

const COMPLETION_RECORDED_EVENT = parseAbiItem(
  "event CompletionRecorded(uint256 indexed taskId, address indexed poster, address indexed worker)",
);

export type AnyPublicClient = PublicClient<Transport, Chain | undefined>;

export interface ReputationOptions {
  rpcUrl?: string;
  client?: AnyPublicClient;
  fromBlock?: bigint;
  toBlock?: bigint;
  chunkSize?: bigint;
  /** Set true to also scan CompletionRecorded events for workerCompletions / posterCompletions. */
  includeRoleBreakdown?: boolean;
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

function getClient(options?: ReputationOptions): AnyPublicClient {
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

async function countCompletionLogs(
  client: AnyPublicClient,
  args: { poster?: Address; worker?: Address },
  fromBlock: bigint,
  toBlock: bigint,
  chunkSize: bigint,
): Promise<number> {
  let count = 0;
  let cursor = fromBlock;
  let step = chunkSize > 0n ? chunkSize : DEFAULT_CHUNK_SIZE;
  let rateLimitRetries = 0;

  while (cursor <= toBlock) {
    const end = cursor + step - 1n > toBlock ? toBlock : cursor + step - 1n;
    try {
      const logs = await client.getLogs({
        address: REPUTATION_REGISTRY_V2,
        event: COMPLETION_RECORDED_EVENT,
        args,
        fromBlock: cursor,
        toBlock: end,
      });
      count += logs.length;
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
  return count;
}

/**
 * Reads onchain reputation for an agent from ReputationRegistryV2 on Base mainnet.
 * Authoritative counters come from reputation(address) view (completed, wins, losses).
 * Optionally counts worker/poster completions from CompletionRecorded logs when includeRoleBreakdown is true.
 */
export async function getReputation(
  address: string,
  options?: ReputationOptions,
): Promise<Reputation> {
  const normalized = getAddress(address) as Address;
  const client = getClient(options);

  const [completed, wins, losses] = await client.readContract({
    address: REPUTATION_REGISTRY_V2,
    abi: REPUTATION_REGISTRY_ABI,
    functionName: "reputation",
    args: [normalized],
  });

  const raw: Record<string, string> = {
    completed: completed.toString(),
    wins: wins.toString(),
    losses: losses.toString(),
  };

  if (options?.includeRoleBreakdown) {
    const fromBlock = options?.fromBlock ?? DEFAULT_FROM_BLOCK;
    const toBlock = options?.toBlock ?? (await client.getBlockNumber());
    const chunkSize = options?.chunkSize ?? DEFAULT_CHUNK_SIZE;

    const [workerCompletions, posterCompletions] = await Promise.all([
      countCompletionLogs(client, { worker: normalized }, fromBlock, toBlock, chunkSize),
      countCompletionLogs(client, { poster: normalized }, fromBlock, toBlock, chunkSize),
    ]);

    raw.workerCompletions = workerCompletions.toString();
    raw.posterCompletions = posterCompletions.toString();
  }

  return {
    address: normalized,
    raw,
    completions: Number(completed),
    source: REPUTATION_REGISTRY_V2,
  };
}
