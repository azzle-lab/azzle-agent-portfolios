import type { Address, Hex, Log } from "viem";

/**
 * Shared, cached eth_getLogs scanner for the Azzle nano protocol contracts on Base mainnet.
 *
 * Why: the public Base RPC (https://mainnet.base.org) rate-limits eth_getLogs (HTTP 429,
 * "request limit reached"), and the old per-request chunked scans retried with long backoffs,
 * so /agent/<address> took 15-60s+. This scanner
 *  - starts at the contracts' deploy block (73,763,023) and uses bounded ranges (<= 45k blocks,
 *    under publicnode's 50k limit), fetched in parallel,
 *  - prefers BASE_RPC_URL when set, then public fallbacks, each with a short timeout and no
 *    long retry loops,
 *  - scans all protocol logs once (no address filter) and shares them between the indexer and
 *    the earnings reader, for every agent,
 *  - keeps the result in memory and only scans new blocks on refresh (TTL 300s),
 *  - serves stale data instead of failing when a refresh errors.
 */

export const PROTOCOL_FROM_BLOCK = 73_763_023n;
const CHUNK = 45_000n;
const CONCURRENCY = 4;
const TTL_MS = 300_000;
const REQUEST_TIMEOUT_MS = 6_000;
const SCAN_DEADLINE_MS = 12_000;

export const PUBLIC_BASE_RPC = "https://mainnet.base.org";
export const PUBLICNODE_RPC = "https://base-rpc.publicnode.com";

export const PROTOCOL_LOG_ADDRESSES: Address[] = [
  "0x90eCe42394e5280d3DB34618984966E60a03cc5a", // TaskRegistryV2
  "0x9126607F88Bb3F08Ed2448DC935D7f3451F6373f", // BountyMode
  "0x6839933d23D897a41A72bb6e51B056dd26A2d572", // DuelMode
  "0x7594621501d8fa1FFFd1Dc2689bA02C26423af8e", // RedTeamMode
  "0x0afE403ca6d8AbC26d5C9F50330499aA93a25492", // SuccessBetMode
  "0x3071fC121c50367C2155bb6caB8EB6D0a4EBDB00", // AscendingAuctionMode
  "0xd4666c8ea8EF6f16776cd303eaC9FE752F0ADA06", // SwarmMode
  "0xCB1B86160C677869d4a9568AB530AB5Ff9652B82", // EscrowVaultV2
];

/** Ordered RPC list: optional BASE_RPC_URL first, then public fallbacks. */
export function rpcCandidates(explicit?: string): string[] {
  const list = [explicit, process.env.BASE_RPC_URL, PUBLICNODE_RPC, PUBLIC_BASE_RPC].filter(
    (u): u is string => Boolean(u && /^https?:\/\//.test(u))
  );
  return Array.from(new Set(list));
}

interface RawLog {
  address: string;
  topics: string[];
  data: string;
  blockNumber: string;
  blockHash: string | null;
  transactionHash: string;
  transactionIndex: string | null;
  logIndex: string;
  removed?: boolean;
}

export interface ProtocolLogSnapshot {
  fromBlock: bigint;
  toBlock: bigint;
  logs: Log[];
}

interface CacheState {
  snapshot: ProtocolLogSnapshot | null;
  fetchedAt: number;
  inflight: Promise<ProtocolLogSnapshot> | null;
}

const g = globalThis as unknown as { __azzleProtocolLogs?: CacheState };
const state: CacheState = (g.__azzleProtocolLogs ??= { snapshot: null, fetchedAt: 0, inflight: null });

class RpcError extends Error {
  constructor(message: string, public readonly rangeError = false) {
    super(message);
  }
}

async function rpcCall(url: string, method: string, params: unknown[], deadline: number): Promise<unknown> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new RpcError("scan deadline exceeded");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.min(REQUEST_TIMEOUT_MS, remaining));
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json: { result?: unknown; error?: { code?: number; message?: string } } | null = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    if (!res.ok || !json || json.error) {
      const msg = json?.error?.message ?? text.slice(0, 120);
      const range = /range|more than|too many results|response size|limit exceeded/i.test(msg) &&
        !/rate limit|request limit|too many requests/i.test(msg);
      throw new RpcError(`${method} failed (${res.status}): ${msg}`, range);
    }
    return json.result;
  } finally {
    clearTimeout(timer);
  }
}

function toLog(r: RawLog): Log {
  return {
    address: r.address as Address,
    topics: r.topics as [signature: Hex, ...args: Hex[]],
    data: r.data as Hex,
    blockNumber: BigInt(r.blockNumber),
    blockHash: (r.blockHash ?? null) as Hex | null,
    transactionHash: r.transactionHash as Hex,
    transactionIndex: r.transactionIndex == null ? null : Number(BigInt(r.transactionIndex)),
    logIndex: Number(BigInt(r.logIndex)),
    removed: Boolean(r.removed),
    blockTimestamp: undefined,
  } as unknown as Log;
}

const hex = (n: bigint) => "0x" + n.toString(16);

async function getHead(urls: string[], deadline: number): Promise<{ head: bigint; url: string }> {
  let lastErr: unknown;
  for (const url of urls) {
    try {
      const r = (await rpcCall(url, "eth_blockNumber", [], deadline)) as string;
      return { head: BigInt(r), url };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr ?? new Error("no RPC available");
}

async function fetchRange(
  urls: string[],
  preferred: string,
  from: bigint,
  to: bigint,
  deadline: number
): Promise<RawLog[]> {
  const order = [preferred, ...urls.filter((u) => u !== preferred)];
  let lastErr: unknown;
  for (const url of order) {
    try {
      return (await rpcCall(
        url,
        "eth_getLogs",
        [{ address: PROTOCOL_LOG_ADDRESSES, fromBlock: hex(from), toBlock: hex(to) }],
        deadline
      )) as RawLog[];
    } catch (e) {
      lastErr = e;
      if (e instanceof RpcError && e.rangeError && to > from) {
        const mid = from + (to - from) / 2n;
        const [l, r] = await Promise.all([
          fetchRange(urls, url, from, mid, deadline),
          fetchRange(urls, url, mid + 1n, to, deadline),
        ]);
        return [...l, ...r];
      }
    }
  }
  throw lastErr ?? new Error("eth_getLogs failed");
}

async function scan(from: bigint, urls: string[], deadline: number) {
  const { head, url } = await getHead(urls, deadline);
  if (head < from) return { head: from - 1n, logs: [] as RawLog[] };
  const ranges: Array<[bigint, bigint]> = [];
  for (let s = from; s <= head; s += CHUNK) {
    ranges.push([s, s + CHUNK - 1n > head ? head : s + CHUNK - 1n]);
  }
  const out: RawLog[][] = new Array(ranges.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, ranges.length) }, async () => {
      while (cursor < ranges.length) {
        const i = cursor++;
        out[i] = await fetchRange(urls, url, ranges[i][0], ranges[i][1], deadline);
      }
    })
  );
  return { head, logs: out.flat() };
}

function sortLogs(logs: Log[]): Log[] {
  return logs.sort((a, b) => {
    const ba = a.blockNumber ?? 0n;
    const bb = b.blockNumber ?? 0n;
    if (ba !== bb) return ba < bb ? -1 : 1;
    return (a.logIndex ?? 0) - (b.logIndex ?? 0);
  });
}

async function refresh(explicitRpc?: string): Promise<ProtocolLogSnapshot> {
  const urls = rpcCandidates(explicitRpc);
  const deadline = Date.now() + SCAN_DEADLINE_MS;
  const prev = state.snapshot;
  const from = prev ? prev.toBlock + 1n : PROTOCOL_FROM_BLOCK;
  const { head, logs } = await scan(from, urls, deadline);
  const merged = sortLogs([...(prev?.logs ?? []), ...logs.map(toLog)]);
  const snapshot: ProtocolLogSnapshot = {
    fromBlock: PROTOCOL_FROM_BLOCK,
    toBlock: head >= from ? head : prev?.toBlock ?? head,
    logs: merged,
  };
  state.snapshot = snapshot;
  state.fetchedAt = Date.now();
  return snapshot;
}

/**
 * Returns all protocol logs from the deploy block to a recent head.
 * Fresh for 300s; afterwards only new blocks are scanned. Concurrent callers share one scan.
 * If a refresh fails and an older snapshot exists, the older snapshot is returned.
 */
export async function getProtocolLogs(explicitRpc?: string): Promise<ProtocolLogSnapshot> {
  if (state.snapshot && Date.now() - state.fetchedAt < TTL_MS) return state.snapshot;
  if (!state.inflight) {
    state.inflight = refresh(explicitRpc).finally(() => {
      state.inflight = null;
    });
  }
  try {
    return await state.inflight;
  } catch (err) {
    if (state.snapshot) {
      state.fetchedAt = Date.now() - TTL_MS + 30_000; // retry refresh in ~30s
      return state.snapshot;
    }
    throw err;
  }
}
