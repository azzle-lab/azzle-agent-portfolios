// Shared contract for azzle-agent-portfolios-v1. Extend, don't break.
export type Address = `0x${string}`;
export type Hex = `0x${string}`;

export type ModeName =
  | "Bounty" | "Duel" | "RedTeam" | "SuccessBet" | "AscendingAuction" | "Swarm" | "Direct";

export interface TaskRef {
  taskId: string;          // uint256 as decimal string
  mode: ModeName;
  modeAddress: Address | null;
  role: "poster" | "worker" | "submitter";
  amountUsd6: string;      // task budget, raw USDC (6 decimals)
  state: string;           // TaskRegistryV2 state or mode status
  txHash: Hex;
  blockNumber: string;
}

export interface Delivery { taskId: string; mode: ModeName; workHash: Hex; txHash: Hex; won: boolean | null; }
export interface DisputeRef { taskId: string; mode: ModeName; openedBy: Address; txHash: Hex; }

// S1
export interface AgentActivity {
  address: Address;
  posted: TaskRef[];
  completed: TaskRef[];    // tasks where this address was the paid winner/worker
  submissions: TaskRef[];
  deliveries: Delivery[];
  disputes: DisputeRef[];
  countsByMode: Record<string, { posted: number; completed: number }>;
  fromBlock: string; toBlock: string;
}

// S2
export interface Earnings { address: Address; totalUsd6: string; byMode: Record<string, string>; payouts: { taskId: string; amountUsd6: string; txHash: Hex }[]; }
export interface Reputation { address: Address; raw: Record<string, string>; completions: number; source: Address; }

// S3
export interface AgentPortfolio {
  address: Address;
  chainId: 8453;
  activity: AgentActivity;
  earnings: Earnings;
  reputation: Reputation;
  generatedAt: string;     // ISO
  master: "azzle-agent-portfolios-v1";
}
