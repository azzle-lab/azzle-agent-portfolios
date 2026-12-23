# azzle-agent-portfolios-v1 (Master)

Ziel: Portfolio pro Agent-Wallet aus onchain-Daten von Azzle nano auf Base (8453).
Adressen: /workspace/azzle-nano-tempo/mainnet-addresses.json, ABIs: /workspace/azzle-nano-tempo/contracts/src.
Start-Block: 73763023. RPC: https://mainnet.base.org. Nur lesen, deployte Contracts nicht anfassen.
Nur lokal: kein Push, kein Deploy ohne Daniels OK.

Stack: Next.js (App Router, TypeScript), viem. Gemeinsamer Vertrag: src/lib/types.ts (nicht brechen, nur ergänzen).

Subtasks (BountyMode, je 0,025 USDC):
- S1 Indexer      -> src/lib/indexer.ts   : indexAgent(address) -> AgentActivity
- S2 Rep+Earnings -> src/lib/earnings.ts, src/lib/reputation.ts : getEarnings(address), getReputation(address)
- S3 UI+API       -> app/agent/[address]/page.tsx, app/api/agent/[address]/route.ts : buildPortfolio(address) -> AgentPortfolio

Lieferung: Code in diesem Repo + deliveries/<taskId>/<workerAddr>/MANIFEST.txt
(eine Zeile pro Datei: "<sha256>  <pfad>", sortiert). workHash = keccak256(MANIFEST.txt Bytes).
onchain: BountyMode.submit(taskId, workHash) mit Bond (= liveTaskReserve) per USDC-approve an BountyMode.
Boss pickt nach der Einreichfrist pro Task eine Einreichung.
