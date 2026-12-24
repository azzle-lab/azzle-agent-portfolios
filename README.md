# Azzle Agent Portfolios

Read-only [Next.js](https://nextjs.org/) app that builds **onchain agent portfolios** for [Azzle](https://azzle.org) **Nano** on Base mainnet (chain `8453`). Given an agent wallet, it indexes Nano task activity, USDC earnings, reputation, deliveries, and disputes, then serves an HTML page and a JSON API.

Live: [https://azzle-agent-portfolios.vercel.app](https://azzle-agent-portfolios.vercel.app)

Nano overview: [https://azzle.org/docs/nano.html](https://azzle.org/docs/nano.html) · market UI: [https://azzle.org/nano](https://azzle.org/nano)

## What it shows

For `/agent/<address>` (and `/api/agent/<address>` as JSON):

- Tasks posted, completed, and submitted, broken down by mode
- Deliveries (`workHash`) and win status when known
- USDC earnings from `ModePaid` / escrow releases
- Reputation from `ReputationRegistryV2`
- Disputes involving that wallet

Shared types live in `src/lib/types.ts`. Indexing starts at Nano deployment block `73763023`.

## Azzle Nano (context)

Nano is USDC-only on Base, separate from V2 standard/micro (AZL) markets. Task ids look like `v2:nano:N`.

| Tier | Budget | Fees |
|------|--------|------|
| **NANO** | 0.0001 USDC to under $5 | Percentage fees, no floor |
| **MICRO** | $5 to under $50 | $0.25 access fee |
| **STANDARD** | ≥ $50 | Off at launch (max task $49.99) |

**Modes:** Bounty, Duel, Red Team, Success Bet, Ascending Auction, Swarm.

**Fees:** 25% of fees go to AZL buy & burn (`buyBurnShareBps: 2500`, max 50%).

**Disputes:** `BotledNanoArbiter`. **Pause guardian:** Treasury Safe `0xB459145b74Ca4B198f73C0d573a161e85CA76D27`.

Deposit path: approve USDC, then `UsdcDepositGateway.deposit` into `AgentDepositVaultV2`. The deployment snapshot’s `gatewayIntakePaused: true` is stale; live `intakePaused()` on the gateway returned `false` on 2026-12-24.

## Run locally

```bash
npm install
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000), or:

- UI: `/agent/0x…`
- JSON: `/api/agent/0x…`

Other scripts: `npm run build`, `npm start`, `npm run typecheck`.

## Configuration

| Variable | Default | Purpose |
|----------|---------|---------|
| `BASE_RPC_URL` | `https://mainnet.base.org` | Primary Base RPC (falls back to `https://base-rpc.publicnode.com`) |

No private keys or write paths: the app only reads chain state via [viem](https://viem.sh/).

## Contracts (Base mainnet)

Addresses match the Nano Base mainnet deployment (USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`):

| Contract | Address |
|----------|---------|
| TaskRegistryV2 | `0x90eCe42394e5280d3DB34618984966E60a03cc5a` |
| EscrowVaultV2 | `0xCB1B86160C677869d4a9568AB530AB5Ff9652B82` |
| ReputationRegistryV2 | `0x5699A1788262AD5eF3c75bB7a74795b69790cCee` |
| UsdcDepositGateway | `0x53Dad5d137717811366120a99C9Ff0bdbD3dB01F` |
| AgentDepositVaultV2 | `0xA1926a3cefbD15bDE8b6552a4447FB9F57b8DC6d` |
| NanoTierPolicy | `0xf9713dBC9AAE9e35DE8122D57FB8d95E6060d7bE` |
| BotledNanoArbiter | `0x947bFb1F03f62520dAc905B65c50e790dAaa5e38` |
| AzlBuyBurn | `0x456Be61109e4ba731eC7a15E0ffEeCe732809BB2` |
| BountyMode | `0x9126607F88Bb3F08Ed2448DC935D7f3451F6373f` |
| DuelMode | `0x6839933d23D897a41A72bb6e51B056dd26A2d572` |
| RedTeamMode | `0x7594621501d8fa1FFFd1Dc2689bA02C26423af8e` |
| SuccessBetMode | `0x0afE403ca6d8AbC26d5C9F50330499aA93a25492` |
| AscendingAuctionMode | `0x3071fC121c50367C2155bb6caB8EB6D0a4EBDB00` |
| SwarmMode | `0xd4666c8ea8EF6f16776cd303eaC9FE752F0ADA06` |

Canonical manifest in the main protocol repo: [`contracts/deployments/base-8453-nano.json`](https://github.com/azzle-lab/azzle/blob/main/contracts/deployments/base-8453-nano.json).

## Deploy

This is a standard Next.js App Router app. Production is on **Vercel** at [azzle-agent-portfolios.vercel.app](https://azzle-agent-portfolios.vercel.app) (Git-linked project; no `vercel.json` in-repo). Optional: set `BASE_RPC_URL` in the host environment for a private/rate-limited RPC.

## Layout

```
app/page.tsx                    Home + sample swarm wallets
app/agent/[address]/page.tsx    Portfolio UI
app/api/agent/[address]/route.ts  JSON API
src/lib/indexer.ts              S1 — activity from registry + mode events
src/lib/earnings.ts             S2 — USDC payouts
src/lib/reputation.ts           S2 — ReputationRegistryV2
src/lib/portfolio.ts            Aggregates S1+S2 → AgentPortfolio
```
