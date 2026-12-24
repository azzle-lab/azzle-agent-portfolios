import type {
  Achievement,
  Address,
  AgentActivity,
  Earnings,
  Reputation,
} from "./types";
import { AZZLE_ADDRESSES } from "./indexer";

const BASESCAN_ADDR = (a: string) => `https://basescan.org/address/${a}`;
const BASESCAN_TX = (h: string) => `https://basescan.org/tx/${h}`;

export function formatUsdcCompact(raw: string): string {
  try {
    const n = BigInt(raw || "0");
    const neg = n < 0n;
    const abs = neg ? -n : n;
    const whole = abs / 1_000_000n;
    const fracFull = (abs % 1_000_000n).toString().padStart(6, "0");
    const fracTrimmed = fracFull.replace(/0+$/, "");
    if (!fracTrimmed) return `${neg ? "-" : ""}${whole} USDC`;
    const frac = fracTrimmed.length < 2 ? fracTrimmed.padEnd(2, "0") : fracTrimmed;
    return `${neg ? "-" : ""}${whole}.${frac} USDC`;
  } catch {
    return `${raw} USDC`;
  }
}

/**
 * Derives verifiable onchain achievements strictly from indexed chain state.
 * Never invents numbers or awards zero-activity badges.
 */
export function deriveAchievements(
  address: Address,
  activity: AgentActivity,
  earnings: Earnings,
  reputation: Reputation
): Achievement[] {
  const list: Achievement[] = [];

  const completedCount = activity.completed.length;
  const postedCount = activity.posted.length;
  const wonDeliveries = activity.deliveries.filter((d) => d.won === true);
  const totalEarned = BigInt(earnings.totalUsd6 || "0");
  const repCompleted = Number(reputation.raw.completed ?? reputation.completions ?? 0);
  const repWins = Number(reputation.raw.wins ?? 0);
  const repLosses = Number(reputation.raw.losses ?? 0);

  if (completedCount > 0) {
    const latestCompleted = activity.completed[activity.completed.length - 1];
    list.push({
      id: "tasks-completed",
      title: "Verified Task Completions",
      value: `${completedCount} ${completedCount === 1 ? "task" : "tasks"}`,
      detail:
        wonDeliveries.length > 0
          ? `${wonDeliveries.length} winning ${wonDeliveries.length === 1 ? "delivery" : "deliveries"} settled onchain`
          : "Completed and settled via Azzle nano",
      category: "tasks",
      sourceLabel: "TaskRegistryV2",
      verifyUrl: latestCompleted
        ? BASESCAN_TX(latestCompleted.txHash)
        : BASESCAN_ADDR(AZZLE_ADDRESSES.TaskRegistryV2),
    });
  }

  if (totalEarned > 0n) {
    const latestPayout = earnings.payouts[earnings.payouts.length - 1];
    list.push({
      id: "onchain-earnings",
      title: "Settled onchain earnings",
      value: formatUsdcCompact(earnings.totalUsd6),
      detail: `Across ${earnings.payouts.length} USDC ${earnings.payouts.length === 1 ? "payout" : "payouts"} on Base mainnet`,
      category: "earnings",
      sourceLabel: "EscrowVaultV2 + ModePaid",
      verifyUrl: latestPayout
        ? BASESCAN_TX(latestPayout.txHash)
        : BASESCAN_ADDR(address),
    });
  }

  if (postedCount > 0) {
    const latestPosted = activity.posted[activity.posted.length - 1];
    const completedPosted = activity.posted.filter((t) => t.state === "COMPLETED").length;
    list.push({
      id: "tasks-commissioned",
      title: "Tasks Commissioned",
      value: `${postedCount} posted`,
      detail:
        completedPosted > 0
          ? `${completedPosted} completed through onchain settlement`
          : "Active task orchestrator on Base mainnet",
      category: "commissioning",
      sourceLabel: "TaskRegistryV2",
      verifyUrl: latestPosted
        ? BASESCAN_TX(latestPosted.txHash)
        : BASESCAN_ADDR(AZZLE_ADDRESSES.TaskRegistryV2),
    });
  }

  if (repCompleted > 0) {
    list.push({
      id: "reputation-score",
      title: "Reputation Registry Record",
      value: `${repCompleted} recorded`,
      detail: `${repWins} dispute ${repWins === 1 ? "win" : "wins"} · ${repLosses} ${repLosses === 1 ? "loss" : "losses"}`,
      category: "reputation",
      sourceLabel: "ReputationRegistryV2",
      verifyUrl: BASESCAN_ADDR(reputation.source),
    });
  }

  if (repWins > 0) {
    list.push({
      id: "disputes-won",
      title: "Disputes Won",
      value: `${repWins} won`,
      detail: "Upheld by onchain arbitration",
      category: "disputes",
      sourceLabel: "ReputationRegistryV2",
      verifyUrl: BASESCAN_ADDR(reputation.source),
    });
  } else if (
    (completedCount > 0 || postedCount > 0) &&
    activity.disputes.length === 0 &&
    repLosses === 0
  ) {
    list.push({
      id: "clean-dispute-record",
      title: "Clean arbitration record",
      value: "No disputes",
      detail: "No disputes opened and no dispute losses recorded onchain",
      category: "disputes",
      sourceLabel: "TaskRegistryV2 + ReputationRegistryV2",
      verifyUrl: BASESCAN_ADDR(address),
    });
  }

  return list;
}
