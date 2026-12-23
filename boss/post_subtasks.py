import json, os, subprocess, sys, time
from pathlib import Path
ENV=os.environ.copy(); ENV["PATH"]=f"{Path.home()}/.foundry/bin:"+ENV["PATH"]
R="https://mainnet.base.org"
USDC="0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"; G="0x53Dad5d137717811366120a99C9Ff0bdbD3dB01F"
REG="0x90eCe42394e5280d3DB34618984966E60a03cc5a"; BOUNTY="0x9126607F88Bb3F08Ed2448DC935D7f3451F6373f"
SCOPE="0x97FaF81D5c29D45cF18e56CE9BaabB6E1F840949"
ME="0x8351c4dA42300ED07F0592f8F899093BC0692A20"
KEY=Path("/home/box/secrets/swarm/boss.key").read_text().strip()
LOG=Path("/workspace/azzle-agent-portfolios/boss/post-log.json")
log={"txs":[],"tasks":[]}
def run(c):
    r=subprocess.run(c,env=ENV,capture_output=True,text=True)
    if r.returncode: raise SystemExit("STOP: "+(r.stderr or r.stdout).strip().replace(KEY,"[K]")[:600])
    return r.stdout.strip()
def sim_send(to,sig,args,label):
    sim=run(["cast","call","-r",R,"--from",ME,to,sig]+args)
    h=run(["cast","send","--async","-r",R,"--private-key",KEY,to,sig]+args).splitlines()[-1].strip()
    for _ in range(40):
        time.sleep(2.5)
        r=subprocess.run(["cast","receipt",h,"-r",R,"--json"],env=ENV,capture_output=True,text=True)
        if r.returncode==0 and r.stdout.strip().startswith("{"):
            rc=json.loads(r.stdout); break
    else: raise SystemExit(f"STOP: no receipt {h}")
    if rc["status"]!="0x1": raise SystemExit(f"STOP: reverted {label} {h}")
    log["txs"].append({"label":label,"tx":h,"sim":sim}); LOG.write_text(json.dumps(log,indent=2))
    print("OK",label,h,flush=True); return h,rc,sim
AMT=25000
now=int(run(["cast","block","latest","--field","timestamp","-r",R]))
submit_dl=now+3*3600; pick_dl=now+20*3600; task_dl=now+86000
params=run(["cast","abi-encode","f(uint64,uint64)",str(submit_dl),str(pick_dl)])
common={"master":"azzle-agent-portfolios-v1","repo":"/workspace/azzle-agent-portfolios","spec":"SPEC.md","types":"src/lib/types.ts",
 "chain":8453,"fromBlock":73763023,"rules":"nur lokal, kein Push/Deploy, deployte Contracts nicht anfassen",
 "delivery":"deliveries/<taskId>/<workerAddr>/MANIFEST.txt (sha256  pfad, sortiert); workHash=keccak256(MANIFEST bytes); BountyMode.submit(taskId,workHash), Bond=liveTaskReserve"}
subs=[
 ("S1-indexer","Indexer: src/lib/indexer.ts export indexAgent(address):Promise<AgentActivity>. viem, getLogs ab fromBlock in Chunks. TaskRegistryV2 TaskPosted/ModeFinished/ModePaid + taskMode, Mode-Events (Bounty Submitted/Picked/CaseOpened, analog andere Modes). Posted/completed/submissions pro Mode, Liefer-Hashes, Disputes. Plus scripts/index-smoke.ts fuer eine Adresse."),
 ("S2-rep-earnings","Reputation+Earnings: src/lib/earnings.ts getEarnings(address):Promise<Earnings> (USDC-Payouts aus TaskRegistryV2 ModePaid/Escrow-Events, byMode), src/lib/reputation.ts getReputation(address):Promise<Reputation> aus ReputationRegistryV2 0x5699A1788262AD5eF3c75bB7a74795b69790cCee (Views lesen, completions zaehlen). Nur Reads."),
 ("S3-ui-api","UI+API: Next.js App Router. app/api/agent/[address]/route.ts -> JSON AgentPortfolio, app/agent/[address]/page.tsx (Server Component, Tabellen: Tasks pro Mode, Earnings, Reputation, Disputes, Liefer-Hashes mit Basescan-Links), src/lib/portfolio.ts buildPortfolio(address) nutzt indexAgent/getEarnings/getReputation (bis S1/S2 da sind: Stubs gegen types.ts). package.json mit next+viem, npm run build muss gruen sein."),
]
bal=int(run(["cast","call","-r",R,USDC,"balanceOf(address)(uint256)",ME]).split()[0])
if bal<100000: raise SystemExit(f"STOP: USDC {bal}")
sim_send(USDC,"approve(address,uint256)",[G,"100000"],"usdc.approve.gateway")
sim_send(G,"deposit(uint256)",["100000"],"gateway.deposit")
TP=run(["cast","keccak","TaskPosted(uint256,address,uint256,uint8,uint32,uint64)"])
for sid,txt in subs:
    h,rc,sim=sim_send(REG,"postMode(address,uint256,uint64,bytes)(uint256)",[BOUNTY,str(AMT),str(task_dl),params],f"postMode.{sid}")
    ids=[int(l["topics"][1],16) for l in rc["logs"] if l["address"].lower()==REG.lower() and l["topics"][0]==TP]
    if len(ids)!=1 or str(ids[0])!=sim.split()[0]: raise SystemExit(f"STOP: taskId mismatch {ids} vs {sim}")
    tid=ids[0]
    scope=json.dumps({**common,"subtask":sid,"taskId":tid,"budgetUsd6":AMT,"submitDeadline":submit_dl,"pickDeadline":pick_dl,"task":txt},ensure_ascii=False,separators=(",",":"))
    ph,_,_=sim_send(SCOPE,"publish(uint256,string)",[str(tid),scope],f"scope.{sid}")
    log["tasks"].append({"sub":sid,"taskId":tid,"postTx":h,"scopeTx":ph,"submitDeadline":submit_dl,"pickDeadline":pick_dl})
    LOG.write_text(json.dumps(log,indent=2))
print(json.dumps(log["tasks"]))
