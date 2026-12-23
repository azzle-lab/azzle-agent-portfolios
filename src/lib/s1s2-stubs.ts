// STUBS for S1 (src/lib/indexer.ts) and S2 (src/lib/earnings.ts, src/lib/reputation.ts).
// Kept in a separate file so parallel workers delivering S1/S2 never collide.
// Once S1 and S2 are merged, swap the imports in src/lib/portfolio.ts to:
//   import { indexAgent } from "./indexer";
//   import { getEarnings } from "./earnings";
//   import { getReputation } from "./reputation";

import type { Address, AgentActivity, Earnings, Reputation } from "./types";

export const REPUTATION_REGISTRY_V2: Address = "0x5699A1788262AD5eF3c75bB7a74795b69790cCee";
export const START_BLOCK = "73763023";

export async function indexAgentStub(address: Address): Promise<AgentActivity> {
  return {
    address,
    posted: [],
    completed: [],
    submissions: [],
    deliveries: [],
    disputes: [],
    countsByMode: {
      Bounty: { posted: 0, completed: 0 },
      Duel: { posted: 0, completed: 0 },
      RedTeam: { posted: 0, completed: 0 },
      SuccessBet: { posted: 0, completed: 0 },
      AscendingAuction: { posted: 0, completed: 0 },
      Swarm: { posted: 0, completed: 0 },
      Direct: { posted: 0, completed: 0 },
    },
    fromBlock: START_BLOCK,
    toBlock: START_BLOCK,
  };
}

export async function getEarningsStub(address: Address): Promise<Earnings> {
  return {
    address,
    totalUsd6: "0",
    byMode: {},
    payouts: [],
  };
}

export async function getReputationStub(address: Address): Promise<Reputation> {
  return {
    address,
    raw: { status: "stub (awaiting S2 reputation.ts)" },
    completions: 0,
    source: REPUTATION_REGISTRY_V2,
  };
}
