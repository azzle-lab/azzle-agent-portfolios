import { getProtocolLogs } from "./protocol-logs";
import {
  createPublicClient,
  decodeEventLog,
  fallback,
  getAddress,
  http,
  parseAbi,
  type Log,
  type PublicClient,
  type Transport,
} from "viem";
import { base } from "viem/chains";
import type {
  Address,
  AgentActivity,
  Delivery,
  DisputeRef,
  Hex,
  ModeName,
  TaskRef,
} from "./types";

export const CHAIN_ID = 8453 as const;
export const DEFAULT_RPC_URL = "https://mainnet.base.org";
export const FALLBACK_RPC_URL = "https://base-rpc.publicnode.com";
export const DEFAULT_FROM_BLOCK = 73763023n;
export const DEFAULT_CHUNK_SIZE = 9_500n;

export const AZZLE_ADDRESSES = {
  TaskRegistryV2: "0x90eCe42394e5280d3DB34618984966E60a03cc5a" as Address,
  BountyMode: "0x9126607F88Bb3F08Ed2448DC935D7f3451F6373f" as Address,
  DuelMode: "0x6839933d23D897a41A72bb6e51B056dd26A2d572" as Address,
  RedTeamMode: "0x7594621501d8fa1FFFd1Dc2689bA02C26423af8e" as Address,
  SuccessBetMode: "0x0afE403ca6d8AbC26d5C9F50330499aA93a25492" as Address,
  AscendingAuctionMode: "0x3071fC121c50367C2155bb6caB8EB6D0a4EBDB00" as Address,
  SwarmMode: "0xd4666c8ea8EF6f16776cd303eaC9FE752F0ADA06" as Address,
} as const;

const ZERO_ADDRESS: Address = "0x0000000000000000000000000000000000000000";

const MODE_BY_ADDRESS: Record<string, ModeName> = {
  [AZZLE_ADDRESSES.BountyMode.toLowerCase()]: "Bounty",
  [AZZLE_ADDRESSES.DuelMode.toLowerCase()]: "Duel",
  [AZZLE_ADDRESSES.RedTeamMode.toLowerCase()]: "RedTeam",
  [AZZLE_ADDRESSES.SuccessBetMode.toLowerCase()]: "SuccessBet",
  [AZZLE_ADDRESSES.AscendingAuctionMode.toLowerCase()]: "AscendingAuction",
  [AZZLE_ADDRESSES.SwarmMode.toLowerCase()]: "Swarm",
};

const TASK_STATE_NAMES = [
  "NONE",
  "POSTED",
  "CLAIMED",
  "ACTIVE",
  "DISPUTED",
  "COMPLETED",
  "CANCELLED",
  "RESOLVED",
  "MODE",
] as const;

const TASK_REGISTRY_ABI = parseAbi([
  "function taskMode(uint256 taskId) view returns (address)",
  "function taskState(uint256 taskId) view returns (uint8)",
  "event TaskPosted(uint256 indexed taskId, address indexed poster, uint256 totalAmount, uint8 tier, uint32 quoteId, uint64 deadline)",
  "event TaskClaimed(uint256 indexed taskId, address indexed worker)",
  "event TaskDelivered(uint256 indexed taskId, uint64 deliveredAt)",
  "event TaskCompleted(uint256 indexed taskId)",
  "event TaskCancelled(uint256 indexed taskId)",
  "event TaskDisputed(uint256 indexed taskId, address indexed opener, bytes32 evidenceHash)",
  "event TaskResolved(uint256 indexed taskId, uint8 resolution, address defaultingParty)",
  "event ModePaid(uint256 indexed taskId, address indexed recipient, uint256 amount)",
  "event ModeFinished(uint256 indexed taskId, address indexed winner)",
]);

const BOUNTY_ABI = parseAbi([
  "event Submitted(uint256 indexed taskId, uint256 index, address indexed worker, bytes32 workHash)",
  "event Picked(uint256 indexed taskId, uint256 index, address indexed worker, bool byJury)",
  "event RejectedAll(uint256 indexed taskId)",
  "event CaseOpened(uint256 indexed taskId, address indexed opener)",
  "event Closed(uint256 indexed taskId, bool decided)",
]);

const DUEL_ABI = parseAbi([
  "event Joined(uint256 indexed taskId, uint256 slot, address indexed worker)",
  "event Submitted(uint256 indexed taskId, uint256 slot, bytes32 workHash)",
  "event DuelDecided(uint256 indexed taskId, address indexed winner, address indexed loser, uint256 winnerAmount, uint256 loserAmount)",
]);

const REDTEAM_ABI = parseAbi([
  "event BuildClaimed(uint256 indexed taskId, address indexed builder)",
  "event BuildSubmitted(uint256 indexed taskId, address indexed builder, bytes32 artifactHash)",
  "event BugReported(uint256 indexed taskId, uint256 index, address indexed reporter, bytes32 reportHash)",
  "event CaseOpened(uint256 indexed taskId, uint256 reportCount)",
  "event Settled(uint256 indexed taskId, uint256 confirmedCount, uint256 perBug, uint256 builderPay, bool decided)",
]);

const SUCCESSBET_ABI = parseAbi([
  "event WorkClaimed(uint256 indexed taskId, address indexed worker)",
  "event WorkSubmitted(uint256 indexed taskId, address indexed worker, bytes32 workHash)",
  "event Rejected(uint256 indexed taskId)",
  "event CaseOpened(uint256 indexed taskId, address indexed opener)",
  "event Resolved(uint256 indexed taskId, uint8 outcome)",
]);

const AUCTION_ABI = parseAbi([
  "event Taken(uint256 indexed taskId, address indexed worker, uint256 agreedPrice, uint64 submitDeadline)",
  "event Submitted(uint256 indexed taskId, address indexed worker, bytes32 workHash)",
  "event Rejected(uint256 indexed taskId)",
  "event CaseOpened(uint256 indexed taskId)",
  "event Settled(uint256 indexed taskId, address indexed worker, uint256 paid, bool approved)",
]);

const SWARM_ABI = parseAbi([
  "event Contributed(uint256 indexed taskId, uint256 index, address indexed worker, bytes32 workHash)",
  "event Accepted(uint256 indexed taskId, uint256 acceptedMask, uint256 count, uint256 share, bool byJury)",
  "event RejectedAll(uint256 indexed taskId)",
  "event CaseOpened(uint256 indexed taskId, address indexed opener)",
  "event Closed(uint256 indexed taskId, bool decided)",
]);

export type BasePublicClient = PublicClient<Transport, typeof base>;

export interface IndexAgentOptions {
  rpcUrl?: string;
  client?: BasePublicClient;
  fromBlock?: bigint;
  toBlock?: bigint;
  chunkSize?: bigint;
  concurrency?: number;
}

interface TaskMeta {
  taskId: bigint;
  poster: Address;
  worker: Address | null;
  amountUsd6: bigint;
  modeAddress: Address | null;
  mode: ModeName;
  state: string;
  postedTxHash: Hex;
  postedBlock: bigint;
}

interface TrackedDelivery {
  taskId: bigint;
  mode: ModeName;
  worker: Address;
  workHash: Hex;
  txHash: Hex;
  blockNumber: bigint;
  index?: bigint;
  won: boolean | null;
}

function sameAddr(a: string | null | undefined, b: string): boolean {
  return Boolean(a && a.toLowerCase() === b.toLowerCase());
}

function modeFromAddress(addr: Address | null): ModeName {
  if (!addr || addr.toLowerCase() === ZERO_ADDRESS) return "Direct";
  return MODE_BY_ADDRESS[addr.toLowerCase()] ?? "Direct";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchLogsChunk(
  client: BasePublicClient,
  addresses: Address[],
  fromBlock: bigint,
  toBlock: bigint,
  depth = 0
): Promise<Log[]> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      return await client.getLogs({
        address: addresses,
        fromBlock,
        toBlock,
      });
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      const isRateLimit =
        msg.includes("429") ||
        msg.includes("rate limit") ||
        msg.includes("request limit") ||
        msg.includes("too many requests");
      const isRangeErr =
        !isRateLimit &&
        (msg.includes("block range") ||
          msg.includes("max block range") ||
          msg.includes("query returned more than") ||
          msg.includes("too many results") ||
          msg.includes("10000") ||
          msg.includes("exceeds max"));
      if (isRangeErr && depth < 6 && toBlock > fromBlock) {
        const mid = fromBlock + (toBlock - fromBlock) / 2n;
        const left = await fetchLogsChunk(client, addresses, fromBlock, mid, depth + 1);
        await sleep(250);
        const right = await fetchLogsChunk(client, addresses, mid + 1n, toBlock, depth + 1);
        return [...left, ...right];
      }
      const backoffMs = isRateLimit ? 2000 * (attempt + 1) : 500 * (attempt + 1);
      await sleep(backoffMs);
    }
  }
  throw lastErr;
}

async function getLogsChunked(
  client: BasePublicClient,
  addresses: Address[],
  fromBlock: bigint,
  toBlock: bigint,
  chunkSize: bigint,
  concurrency: number
): Promise<Log[]> {
  if (toBlock < fromBlock) return [];
  const ranges: Array<{ from: bigint; to: bigint }> = [];
  for (let start = fromBlock; start <= toBlock; start += chunkSize) {
    const end = start + chunkSize - 1n > toBlock ? toBlock : start + chunkSize - 1n;
    ranges.push({ from: start, to: end });
  }

  const results: Log[][] = new Array(ranges.length);
  let cursor = 0;

  async function worker() {
    while (cursor < ranges.length) {
      const idx = cursor++;
      const r = ranges[idx];
      results[idx] = await fetchLogsChunk(client, addresses, r.from, r.to);
      if (cursor < ranges.length) await sleep(150);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, ranges.length) }, () => worker());
  await Promise.all(workers);

  return results.flat().sort((a, b) => {
    const ba = a.blockNumber ?? 0n;
    const bb = b.blockNumber ?? 0n;
    if (ba !== bb) return ba < bb ? -1 : 1;
    const la = a.logIndex ?? 0;
    const lb = b.logIndex ?? 0;
    return la - lb;
  });
}

function tryDecode<TAbi extends readonly unknown[]>(
  abi: TAbi,
  log: Log
): { eventName: string; args: Record<string, unknown> } | null {
  try {
    const decoded = decodeEventLog({
      abi,
      data: log.data,
      topics: log.topics,
      strict: false,
    });
    return {
      eventName: String(decoded.eventName),
      args: (decoded.args ?? {}) as Record<string, unknown>,
    };
  } catch {
    return null;
  }
}

export async function indexAgent(
  address: Address,
  options: IndexAgentOptions = {}
): Promise<AgentActivity> {
  const target = getAddress(address) as Address;
  const targetLower = target.toLowerCase();

  const primaryRpc = options.rpcUrl ?? process.env.BASE_RPC_URL ?? DEFAULT_RPC_URL;
  const transports =
    primaryRpc === FALLBACK_RPC_URL
      ? [http(primaryRpc, { retryCount: 1, timeout: 30_000 })]
      : [
          http(primaryRpc, { retryCount: 0, timeout: 20_000 }),
          http(FALLBACK_RPC_URL, { retryCount: 1, timeout: 30_000 }),
        ];

  const client: BasePublicClient =
    options.client ??
    createPublicClient({
      chain: base,
      transport: fallback(transports),
    });

  // Default path: shared cached protocol log scan (parallel, bounded ranges, 300s TTL).
  const useSharedScan =
    !options.client && options.fromBlock === undefined && options.toBlock === undefined;
  const shared = useSharedScan ? await getProtocolLogs(options.rpcUrl) : null;
  const fromBlock = options.fromBlock ?? shared?.fromBlock ?? DEFAULT_FROM_BLOCK;
  const toBlock = options.toBlock ?? (shared ? shared.toBlock : await client.getBlockNumber());
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const concurrency = options.concurrency ?? 2;

  const watchedAddresses: Address[] = [
    AZZLE_ADDRESSES.TaskRegistryV2,
    AZZLE_ADDRESSES.BountyMode,
    AZZLE_ADDRESSES.DuelMode,
    AZZLE_ADDRESSES.RedTeamMode,
    AZZLE_ADDRESSES.SuccessBetMode,
    AZZLE_ADDRESSES.AscendingAuctionMode,
    AZZLE_ADDRESSES.SwarmMode,
  ];
  const watchedSet = new Set(watchedAddresses.map((a) => a.toLowerCase()));

  const logs =
    useSharedScan
      ? (await getProtocolLogs(options.rpcUrl)).logs.filter((l) =>
          watchedSet.has(l.address.toLowerCase())
        )
      : await getLogsChunked(
          client,
          watchedAddresses,
          fromBlock,
          toBlock,
          chunkSize,
          concurrency
        );

  const tasks = new Map<string, TaskMeta>();
  const duelSlots = new Map<string, Address>();
  const allDeliveries: TrackedDelivery[] = [];
  const submissionRefs = new Map<string, TaskRef>();
  const completedByTask = new Map<string, { txHash: Hex; blockNumber: bigint }>();
  const disputes: DisputeRef[] = [];
  const seenDisputes = new Set<string>();

  const registryLower = AZZLE_ADDRESSES.TaskRegistryV2.toLowerCase();
  const bountyLower = AZZLE_ADDRESSES.BountyMode.toLowerCase();
  const duelLower = AZZLE_ADDRESSES.DuelMode.toLowerCase();
  const redTeamLower = AZZLE_ADDRESSES.RedTeamMode.toLowerCase();
  const successBetLower = AZZLE_ADDRESSES.SuccessBetMode.toLowerCase();
  const auctionLower = AZZLE_ADDRESSES.AscendingAuctionMode.toLowerCase();
  const swarmLower = AZZLE_ADDRESSES.SwarmMode.toLowerCase();

  // Pass 1: TaskRegistryV2 events
  for (const log of logs) {
    if (log.address.toLowerCase() !== registryLower) continue;
    const dec = tryDecode(TASK_REGISTRY_ABI, log);
    if (!dec) continue;

    const txHash = (log.transactionHash ?? "0x") as Hex;
    const blockNumber = log.blockNumber ?? 0n;
    const taskId = dec.args.taskId as bigint | undefined;
    if (taskId === undefined) continue;
    const key = taskId.toString();

    if (dec.eventName === "TaskPosted") {
      const poster = getAddress(dec.args.poster as Address) as Address;
      const totalAmount = (dec.args.totalAmount as bigint) ?? 0n;
      tasks.set(key, {
        taskId,
        poster,
        worker: null,
        amountUsd6: totalAmount,
        modeAddress: null,
        mode: "Direct",
        state: "POSTED",
        postedTxHash: txHash,
        postedBlock: blockNumber,
      });
    } else if (dec.eventName === "TaskClaimed") {
      const meta = tasks.get(key);
      if (meta) {
        meta.worker = getAddress(dec.args.worker as Address) as Address;
        meta.state = "CLAIMED";
      }
    } else if (dec.eventName === "TaskCompleted") {
      const meta = tasks.get(key);
      if (meta) {
        meta.state = "COMPLETED";
        if (sameAddr(meta.worker, targetLower) && !completedByTask.has(key)) {
          completedByTask.set(key, { txHash, blockNumber });
        }
      }
    } else if (dec.eventName === "TaskCancelled") {
      const meta = tasks.get(key);
      if (meta) meta.state = "CANCELLED";
    } else if (dec.eventName === "TaskDisputed") {
      const meta = tasks.get(key);
      if (meta) meta.state = "DISPUTED";
    } else if (dec.eventName === "TaskResolved") {
      const meta = tasks.get(key);
      if (meta) meta.state = "RESOLVED";
    } else if (dec.eventName === "ModePaid") {
      const recipient = getAddress(dec.args.recipient as Address) as Address;
      const amount = (dec.args.amount as bigint) ?? 0n;
      if (amount > 0n && sameAddr(recipient, targetLower)) {
        if (!completedByTask.has(key)) {
          completedByTask.set(key, { txHash, blockNumber });
        }
      }
    } else if (dec.eventName === "ModeFinished") {
      const winner = getAddress(dec.args.winner as Address) as Address;
      const meta = tasks.get(key);
      if (meta) {
        meta.state = "COMPLETED";
        if (winner.toLowerCase() !== ZERO_ADDRESS) {
          meta.worker = winner;
        }
      }
      if (sameAddr(winner, targetLower) && !completedByTask.has(key)) {
        completedByTask.set(key, { txHash, blockNumber });
      }
    }
  }

  // Resolve authoritative taskMode and taskState from TaskRegistryV2
  const taskIds = Array.from(tasks.values()).map((t) => t.taskId);
  if (taskIds.length > 0) {
    const modeCalls = taskIds.map((id) => ({
      address: AZZLE_ADDRESSES.TaskRegistryV2,
      abi: TASK_REGISTRY_ABI,
      functionName: "taskMode" as const,
      args: [id] as const,
    }));
    const stateCalls = taskIds.map((id) => ({
      address: AZZLE_ADDRESSES.TaskRegistryV2,
      abi: TASK_REGISTRY_ABI,
      functionName: "taskState" as const,
      args: [id] as const,
    }));

    const [modeRes, stateRes] = await Promise.all([
      client.multicall({ contracts: modeCalls, allowFailure: true }),
      client.multicall({ contracts: stateCalls, allowFailure: true }),
    ]);

    for (let i = 0; i < taskIds.length; i++) {
      const meta = tasks.get(taskIds[i].toString());
      if (!meta) continue;
      const m = modeRes[i];
      if (m.status === "success" && typeof m.result === "string") {
        const modeAddr = getAddress(m.result) as Address;
        meta.modeAddress = modeAddr.toLowerCase() === ZERO_ADDRESS ? null : modeAddr;
        meta.mode = modeFromAddress(meta.modeAddress);
      }
      const s = stateRes[i];
      if (s.status === "success" && typeof s.result === "number") {
        meta.state = TASK_STATE_NAMES[s.result] ?? String(s.result);
      }
    }
  }

  const recordSubmission = (
    taskId: bigint,
    mode: ModeName,
    modeAddress: Address,
    worker: Address,
    workHash: Hex,
    txHash: Hex,
    blockNumber: bigint,
    index?: bigint
  ) => {
    const key = taskId.toString();
    const meta = tasks.get(key);
    if (meta && !meta.modeAddress) {
      meta.modeAddress = modeAddress;
      meta.mode = mode;
    }
    allDeliveries.push({
      taskId,
      mode,
      worker,
      workHash,
      txHash,
      blockNumber,
      index,
      won: null,
    });
    if (sameAddr(worker, targetLower)) {
      const refKey = key + ":" + txHash;
      if (!submissionRefs.has(refKey)) {
        submissionRefs.set(refKey, {
          taskId: key,
          mode,
          modeAddress,
          role: "submitter",
          amountUsd6: (meta?.amountUsd6 ?? 0n).toString(),
          state: meta?.state ?? "MODE",
          txHash,
          blockNumber: blockNumber.toString(),
        });
      }
    }
  };

  const recordDispute = (taskId: bigint, mode: ModeName, openedBy: Address, txHash: Hex) => {
    const key = taskId.toString();
    const meta = tasks.get(key);
    const involvesTarget =
      sameAddr(openedBy, targetLower) ||
      sameAddr(meta?.poster, targetLower) ||
      sameAddr(meta?.worker, targetLower) ||
      allDeliveries.some((d) => d.taskId === taskId && sameAddr(d.worker, targetLower));
    if (!involvesTarget) return;
    const dedup = key + ":" + txHash;
    if (seenDisputes.has(dedup)) return;
    seenDisputes.add(dedup);
    disputes.push({
      taskId: key,
      mode,
      openedBy,
      txHash,
    });
  };

  // Pass 2: Mode events + TaskRegistryV2 TaskDisputed
  const deferredDisputes: Array<{ taskId: bigint; mode: ModeName; openedBy: Address; txHash: Hex }> = [];

  for (const log of logs) {
    const addr = log.address.toLowerCase();
    const txHash = (log.transactionHash ?? "0x") as Hex;
    const blockNumber = log.blockNumber ?? 0n;

    if (addr === registryLower) {
      const dec = tryDecode(TASK_REGISTRY_ABI, log);
      if (dec?.eventName === "TaskDisputed") {
        const taskId = dec.args.taskId as bigint;
        const opener = getAddress(dec.args.opener as Address) as Address;
        const meta = tasks.get(taskId.toString());
        deferredDisputes.push({
          taskId,
          mode: meta?.mode ?? "Direct",
          openedBy: opener,
          txHash,
        });
      }
      continue;
    }

    if (addr === bountyLower) {
      const dec = tryDecode(BOUNTY_ABI, log);
      if (!dec) continue;
      const taskId = dec.args.taskId as bigint;
      if (dec.eventName === "Submitted") {
        recordSubmission(
          taskId,
          "Bounty",
          AZZLE_ADDRESSES.BountyMode,
          getAddress(dec.args.worker as Address) as Address,
          dec.args.workHash as Hex,
          txHash,
          blockNumber,
          dec.args.index as bigint
        );
      } else if (dec.eventName === "Picked") {
        const winner = getAddress(dec.args.worker as Address) as Address;
        const winIdx = dec.args.index as bigint;
        for (const d of allDeliveries) {
          if (d.taskId === taskId && d.mode === "Bounty") {
            d.won = d.index === winIdx && sameAddr(d.worker, winner);
          }
        }
      } else if (dec.eventName === "CaseOpened") {
        deferredDisputes.push({
          taskId,
          mode: "Bounty",
          openedBy: getAddress(dec.args.opener as Address) as Address,
          txHash,
        });
      }
      continue;
    }

    if (addr === duelLower) {
      const dec = tryDecode(DUEL_ABI, log);
      if (!dec) continue;
      const taskId = dec.args.taskId as bigint;
      if (dec.eventName === "Joined") {
        const slot = dec.args.slot as bigint;
        const worker = getAddress(dec.args.worker as Address) as Address;
        duelSlots.set(taskId.toString() + ":" + slot.toString(), worker);
      } else if (dec.eventName === "Submitted") {
        const slot = dec.args.slot as bigint;
        const worker = duelSlots.get(taskId.toString() + ":" + slot.toString()) ?? ZERO_ADDRESS;
        recordSubmission(
          taskId,
          "Duel",
          AZZLE_ADDRESSES.DuelMode,
          worker,
          dec.args.workHash as Hex,
          txHash,
          blockNumber,
          slot
        );
      } else if (dec.eventName === "DuelDecided") {
        const winner = getAddress(dec.args.winner as Address) as Address;
        for (const d of allDeliveries) {
          if (d.taskId === taskId && d.mode === "Duel") {
            d.won = sameAddr(d.worker, winner);
          }
        }
      }
      continue;
    }

    if (addr === redTeamLower) {
      const dec = tryDecode(REDTEAM_ABI, log);
      if (!dec) continue;
      const taskId = dec.args.taskId as bigint;
      if (dec.eventName === "BuildSubmitted") {
        recordSubmission(
          taskId,
          "RedTeam",
          AZZLE_ADDRESSES.RedTeamMode,
          getAddress(dec.args.builder as Address) as Address,
          dec.args.artifactHash as Hex,
          txHash,
          blockNumber
        );
      } else if (dec.eventName === "BugReported") {
        recordSubmission(
          taskId,
          "RedTeam",
          AZZLE_ADDRESSES.RedTeamMode,
          getAddress(dec.args.reporter as Address) as Address,
          dec.args.reportHash as Hex,
          txHash,
          blockNumber,
          dec.args.index as bigint
        );
      } else if (dec.eventName === "CaseOpened") {
        const meta = tasks.get(taskId.toString());
        deferredDisputes.push({
          taskId,
          mode: "RedTeam",
          openedBy: meta?.poster ?? ZERO_ADDRESS,
          txHash,
        });
      }
      continue;
    }

    if (addr === successBetLower) {
      const dec = tryDecode(SUCCESSBET_ABI, log);
      if (!dec) continue;
      const taskId = dec.args.taskId as bigint;
      if (dec.eventName === "WorkSubmitted") {
        recordSubmission(
          taskId,
          "SuccessBet",
          AZZLE_ADDRESSES.SuccessBetMode,
          getAddress(dec.args.worker as Address) as Address,
          dec.args.workHash as Hex,
          txHash,
          blockNumber
        );
      } else if (dec.eventName === "CaseOpened") {
        deferredDisputes.push({
          taskId,
          mode: "SuccessBet",
          openedBy: getAddress(dec.args.opener as Address) as Address,
          txHash,
        });
      } else if (dec.eventName === "Resolved") {
        const outcome = Number(dec.args.outcome ?? 0);
        for (const d of allDeliveries) {
          if (d.taskId === taskId && d.mode === "SuccessBet") {
            d.won = outcome === 1 ? true : outcome === 2 ? false : null;
          }
        }
      }
      continue;
    }

    if (addr === auctionLower) {
      const dec = tryDecode(AUCTION_ABI, log);
      if (!dec) continue;
      const taskId = dec.args.taskId as bigint;
      if (dec.eventName === "Submitted") {
        recordSubmission(
          taskId,
          "AscendingAuction",
          AZZLE_ADDRESSES.AscendingAuctionMode,
          getAddress(dec.args.worker as Address) as Address,
          dec.args.workHash as Hex,
          txHash,
          blockNumber
        );
      } else if (dec.eventName === "CaseOpened") {
        const meta = tasks.get(taskId.toString());
        deferredDisputes.push({
          taskId,
          mode: "AscendingAuction",
          openedBy: meta?.worker ?? ZERO_ADDRESS,
          txHash,
        });
      } else if (dec.eventName === "Settled") {
        const worker = getAddress(dec.args.worker as Address) as Address;
        const approved = Boolean(dec.args.approved);
        for (const d of allDeliveries) {
          if (d.taskId === taskId && d.mode === "AscendingAuction" && sameAddr(d.worker, worker)) {
            d.won = approved;
          }
        }
      }
      continue;
    }

    if (addr === swarmLower) {
      const dec = tryDecode(SWARM_ABI, log);
      if (!dec) continue;
      const taskId = dec.args.taskId as bigint;
      if (dec.eventName === "Contributed") {
        recordSubmission(
          taskId,
          "Swarm",
          AZZLE_ADDRESSES.SwarmMode,
          getAddress(dec.args.worker as Address) as Address,
          dec.args.workHash as Hex,
          txHash,
          blockNumber,
          dec.args.index as bigint
        );
      } else if (dec.eventName === "Accepted") {
        const mask = (dec.args.acceptedMask as bigint) ?? 0n;
        for (const d of allDeliveries) {
          if (d.taskId === taskId && d.mode === "Swarm" && d.index !== undefined) {
            d.won = ((mask >> d.index) & 1n) === 1n;
          }
        }
      } else if (dec.eventName === "CaseOpened") {
        deferredDisputes.push({
          taskId,
          mode: "Swarm",
          openedBy: getAddress(dec.args.opener as Address) as Address,
          txHash,
        });
      }
      continue;
    }
  }

  for (const disp of deferredDisputes) {
    recordDispute(disp.taskId, disp.mode, disp.openedBy, disp.txHash);
  }

  // Fallback for modes that settle via ModePaid without a dedicated per-delivery win flag (e.g. RedTeam)
  for (const d of allDeliveries) {
    if (d.won === null && sameAddr(d.worker, targetLower) && completedByTask.has(d.taskId.toString())) {
      d.won = true;
    }
  }

  const posted: TaskRef[] = [];
  const completed: TaskRef[] = [];
  const countsByMode: Record<string, { posted: number; completed: number }> = {};

  const bumpMode = (mode: ModeName, field: "posted" | "completed") => {
    if (!countsByMode[mode]) {
      countsByMode[mode] = { posted: 0, completed: 0 };
    }
    countsByMode[mode][field] += 1;
  };

  const sortedTasks = Array.from(tasks.values()).sort((a, b) =>
    a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0
  );

  for (const meta of sortedTasks) {
    const key = meta.taskId.toString();
    if (sameAddr(meta.poster, targetLower)) {
      posted.push({
        taskId: key,
        mode: meta.mode,
        modeAddress: meta.modeAddress,
        role: "poster",
        amountUsd6: meta.amountUsd6.toString(),
        state: meta.state,
        txHash: meta.postedTxHash,
        blockNumber: meta.postedBlock.toString(),
      });
      bumpMode(meta.mode, "posted");
    }

    const comp = completedByTask.get(key);
    if (comp) {
      completed.push({
        taskId: key,
        mode: meta.mode,
        modeAddress: meta.modeAddress,
        role: "worker",
        amountUsd6: meta.amountUsd6.toString(),
        state: meta.state,
        txHash: comp.txHash,
        blockNumber: comp.blockNumber.toString(),
      });
      bumpMode(meta.mode, "completed");
    }
  }

  const deliveries: Delivery[] = allDeliveries
    .filter((d) => sameAddr(d.worker, targetLower))
    .map((d) => ({
      taskId: d.taskId.toString(),
      mode: d.mode,
      workHash: d.workHash,
      txHash: d.txHash,
      won: d.won,
    }));

  return {
    address: target,
    posted,
    completed,
    submissions: Array.from(submissionRefs.values()),
    deliveries,
    disputes,
    countsByMode,
    fromBlock: fromBlock.toString(),
    toBlock: toBlock.toString(),
  };
}
