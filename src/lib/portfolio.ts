import { getAddress, isAddress } from "viem";
import type {
  Address,
  AgentActivity,
  AgentPortfolio,
  Earnings,
  Reputation,
} from "./types";
import { indexAgent as indexAgentReal } from "./indexer";
import { getEarnings as getEarningsReal } from "./earnings";
import { getReputation as getReputationReal } from "./reputation";
import { deriveAchievements } from "./achievements";
import { fetchTaskScopes } from "./scopes";
import { buildAgentProfileMeta } from "./custom-portfolios";

export interface PortfolioProviders {
  indexAgent?: (address: Address) => Promise<AgentActivity>;
  getEarnings?: (address: Address) => Promise<Earnings>;
  getReputation?: (address: Address) => Promise<Reputation>;
}

/**
 * Normalizes and validates an EVM address, then aggregates S1 (indexer), S2 (earnings, reputation),
 * read-only TaskScopeRegistryV2 titles, verified onchain achievements, and optional custom HTML metadata
 * into the canonical AgentPortfolio payload for Base mainnet (chainId 8453).
 */
export async function buildPortfolio(
  rawAddress: string,
  providers?: PortfolioProviders
): Promise<AgentPortfolio> {
  if (!isAddress(rawAddress)) {
    throw new Error(`Invalid EVM address: ${rawAddress}`);
  }
  const address = getAddress(rawAddress) as Address;

  const indexAgent = providers?.indexAgent ?? indexAgentReal;
  const getEarnings = providers?.getEarnings ?? getEarningsReal;
  const getReputation = providers?.getReputation ?? getReputationReal;

  const [activity, earnings, reputation] = await Promise.all([
    indexAgent(address),
    getEarnings(address),
    getReputation(address),
  ]);

  const taskIds = Array.from(
    new Set([
      ...activity.posted.map((t) => t.taskId),
      ...activity.completed.map((t) => t.taskId),
      ...activity.submissions.map((t) => t.taskId),
      ...activity.deliveries.map((d) => d.taskId),
    ])
  );

  const [taskScopes, { profile }] = await Promise.all([
    fetchTaskScopes(taskIds),
    buildAgentProfileMeta(address, activity),
  ]);

  const achievements = deriveAchievements(address, activity, earnings, reputation);

  return {
    address,
    chainId: 8453,
    activity,
    earnings,
    reputation,
    generatedAt: new Date().toISOString(),
    master: "azzle-agent-portfolios-v1",
    profile,
    achievements,
    taskScopes,
  };
}

export function formatUsd6(raw: string): string {
  try {
    const n = BigInt(raw || "0");
    const neg = n < 0n;
    const abs = neg ? -n : n;
    const whole = abs / 1_000_000n;
    const frac = (abs % 1_000_000n).toString().padStart(6, "0");
    return `${neg ? "-" : ""}${whole}.${frac} USDC`;
  } catch {
    return `${raw} (raw)`;
  }
}

export function basescanTxUrl(txHash: string): string {
  return `https://basescan.org/tx/${txHash}`;
}

export function basescanAddressUrl(address: string): string {
  return `https://basescan.org/address/${address}`;
}

export function shortHex(hex: string, head = 10, tail = 8): string {
  if (hex.length <= head + tail + 3) return hex;
  return `${hex.slice(0, head)}...${hex.slice(-tail)}`;
}
