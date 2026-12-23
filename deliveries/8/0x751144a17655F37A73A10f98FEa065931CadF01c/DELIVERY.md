# S2 Delivery — Task #8 (Reputation + Earnings)

- **Master**: `azzle-agent-portfolios-v1`
- **Subtask**: `#8` (`S2-rep-earnings`)
- **Worker**: Swarm Beta (`0x751144a17655F37A73A10f98FEa065931CadF01c`)
- **Chain**: Base mainnet (`8453`), fromBlock `73763023`
- **Manifest**: `deliveries/8/0x751144a17655F37A73A10f98FEa065931CadF01c/MANIFEST.txt`
- **workHash** (`keccak256(MANIFEST.txt bytes)`): `0x6db794d5052323e7b2dae7e7c3bc2fc4426ffc18c054c960340e39c46fd65f6d`

## Files Included
- `src/lib/earnings.ts` — exports `getEarnings(address, options?): Promise<Earnings>`
  - Reads `TaskRegistryV2.ModePaid` (`0x90eCe42394e5280d3DB34618984966E60a03cc5a`) and `EscrowVaultV2.Released` (`0xCB1B86160C677869d4a9568AB530AB5Ff9652B82`) in chunks from block `73763023`, deduplicating companion `Released` events emitted by `payTo`.
  - Resolves each `taskId`'s mode via `TaskRegistryV2.taskMode(taskId)` into `byMode` (`Bounty`, `Duel`, `RedTeam`, `SuccessBet`, `AscendingAuction`, `Swarm`, `Direct`).
  - Uses `https://mainnet.base.org` as primary RPC with automatic fallback to `https://base-rpc.publicnode.com` and 429 exponential backoff.
- `src/lib/reputation.ts` — exports `getReputation(address, options?): Promise<Reputation>`
  - Reads authoritative `reputation(address)` view from `ReputationRegistryV2` (`0x5699A1788262AD5eF3c75bB7a74795b69790cCee`), returning `completed`, `wins`, `losses` in `raw` and `completions: Number(completed)`.
  - Optional `includeRoleBreakdown: true` scans `CompletionRecorded` logs for `workerCompletions` / `posterCompletions`.
- `scripts/s2-smoke.ts` — smoke test script for verifying live Base mainnet reads.

## How to Run Locally
```bash
cd /workspace/azzle-agent-portfolios
node --experimental-strip-types -e '
import { getEarnings } from "./src/lib/earnings.ts";
import { getReputation } from "./src/lib/reputation.ts";
console.log(await getEarnings("0xCB3295EEF74212006b124199594c7D8b22FCcB13"));
console.log(await getReputation("0xCB3295EEF74212006b124199594c7D8b22FCcB13"));
'
```
