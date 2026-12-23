import Link from "next/link";
import { isAddress } from "viem";
import {
  basescanAddressUrl,
  basescanTxUrl,
  buildPortfolio,
  formatUsd6,
  shortHex,
} from "@/lib/portfolio";
import type { ModeName, TaskRef } from "@/lib/types";

export const dynamic = "force-dynamic";

const ALL_MODES: ModeName[] = [
  "Bounty",
  "Duel",
  "RedTeam",
  "SuccessBet",
  "AscendingAuction",
  "Swarm",
  "Direct",
];

export default async function AgentPortfolioPage(props: {
  params: Promise<{ address: string }>;
}) {
  const { address } = await props.params;

  if (!isAddress(address)) {
    return (
      <main className="container">
        <h1>Invalid Agent Address</h1>
        <p className="muted">
          <code>{address}</code> is not a valid EVM address on Base (chain 8453).
        </p>
        <p>
          <Link href="/">Back to Home</Link>
        </p>
      </main>
    );
  }

  const portfolio = await buildPortfolio(address);
  const { activity, earnings, reputation } = portfolio;

  const allTaskRefs: TaskRef[] = [
    ...activity.posted,
    ...activity.completed,
    ...activity.submissions,
  ];

  const modeRows = Array.from(
    new Set([...ALL_MODES, ...Object.keys(activity.countsByMode)])
  ).map((mode) => ({
    mode,
    posted: activity.countsByMode[mode]?.posted ?? 0,
    completed: activity.countsByMode[mode]?.completed ?? 0,
    earningsUsd6: earnings.byMode[mode] ?? "0",
  }));

  const repEntries = Object.entries(reputation.raw);

  return (
    <main className="container">
      <header className="header">
        <div>
          <p className="eyebrow">Azzle Nano · Base Mainnet (8453) · {portfolio.master}</p>
          <h1 className="mono">{portfolio.address}</h1>
          <div className="links">
            <a
              href={basescanAddressUrl(portfolio.address)}
              target="_blank"
              rel="noreferrer"
            >
              Basescan Address ↗
            </a>
            <a href={`/api/agent/${portfolio.address}`}>JSON API</a>
            <span className="muted">
              Blocks {activity.fromBlock}–{activity.toBlock} · Generated {portfolio.generatedAt}
            </span>
          </div>
        </div>
      </header>

      <section className="kpis">
        <div className="card">
          <div className="label">Total Earnings</div>
          <div className="value">{formatUsd6(earnings.totalUsd6)}</div>
          <div className="sub mono">{earnings.totalUsd6} raw</div>
        </div>
        <div className="card">
          <div className="label">Completions (Reputation)</div>
          <div className="value">{reputation.completions}</div>
          <div className="sub">
            <a
              href={basescanAddressUrl(reputation.source)}
              target="_blank"
              rel="noreferrer"
            >
              Registry {shortHex(reputation.source, 8, 6)} ↗
            </a>
          </div>
        </div>
        <div className="card">
          <div className="label">Tasks (Posted / Completed / Submits)</div>
          <div className="value">
            {activity.posted.length} / {activity.completed.length} / {activity.submissions.length}
          </div>
          <div className="sub">{activity.deliveries.length} deliveries</div>
        </div>
        <div className="card">
          <div className="label">Disputes</div>
          <div className="value">{activity.disputes.length}</div>
          <div className="sub">onchain arbitration</div>
        </div>
      </section>

      <section className="section">
        <h2>Tasks pro Mode</h2>
        <table>
          <thead>
            <tr>
              <th>Mode</th>
              <th>Posted</th>
              <th>Completed</th>
              <th>Earnings</th>
            </tr>
          </thead>
          <tbody>
            {modeRows.map((row) => (
              <tr key={row.mode}>
                <td>{row.mode}</td>
                <td>{row.posted}</td>
                <td>{row.completed}</td>
                <td className="mono">{formatUsd6(row.earningsUsd6)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {allTaskRefs.length > 0 && (
          <>
            <h3>Task-Aktivität (Detail)</h3>
            <table>
              <thead>
                <tr>
                  <th>Task ID</th>
                  <th>Mode</th>
                  <th>Role</th>
                  <th>Budget</th>
                  <th>State</th>
                  <th>Block</th>
                  <th>Tx</th>
                </tr>
              </thead>
              <tbody>
                {allTaskRefs.map((t, idx) => (
                  <tr key={`${t.taskId}-${t.role}-${t.txHash}-${idx}`}>
                    <td className="mono">#{t.taskId}</td>
                    <td>{t.mode}</td>
                    <td>{t.role}</td>
                    <td className="mono">{formatUsd6(t.amountUsd6)}</td>
                    <td>{t.state}</td>
                    <td className="mono">{t.blockNumber}</td>
                    <td className="mono">
                      <a href={basescanTxUrl(t.txHash)} target="_blank" rel="noreferrer">
                        {shortHex(t.txHash)} ↗
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      <section className="section">
        <h2>Earnings</h2>
        <p className="muted">
          Total: <strong className="mono">{formatUsd6(earnings.totalUsd6)}</strong> (
          <span className="mono">{earnings.totalUsd6}</span> raw USDC)
        </p>
        <table>
          <thead>
            <tr>
              <th>Task ID</th>
              <th>Amount</th>
              <th>Raw (usd6)</th>
              <th>Basescan Tx</th>
            </tr>
          </thead>
          <tbody>
            {earnings.payouts.length === 0 ? (
              <tr>
                <td colSpan={4} className="muted">
                  Keine Payouts gefunden.
                </td>
              </tr>
            ) : (
              earnings.payouts.map((p, idx) => (
                <tr key={`${p.taskId}-${p.txHash}-${idx}`}>
                  <td className="mono">#{p.taskId}</td>
                  <td className="mono">{formatUsd6(p.amountUsd6)}</td>
                  <td className="mono">{p.amountUsd6}</td>
                  <td className="mono">
                    <a href={basescanTxUrl(p.txHash)} target="_blank" rel="noreferrer">
                      {shortHex(p.txHash)} ↗
                    </a>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="section">
        <h2>Reputation</h2>
        <p className="muted">
          Source:{" "}
          <a
            className="mono"
            href={basescanAddressUrl(reputation.source)}
            target="_blank"
            rel="noreferrer"
          >
            {reputation.source} ↗
          </a>{" "}
          · Completions: <strong>{reputation.completions}</strong>
        </p>
        <table>
          <thead>
            <tr>
              <th>Field</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            {repEntries.length === 0 ? (
              <tr>
                <td colSpan={2} className="muted">
                  Keine Reputation-Felder vorhanden.
                </td>
              </tr>
            ) : (
              repEntries.map(([k, v]) => (
                <tr key={k}>
                  <td className="mono">{k}</td>
                  <td className="mono">{v}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="section">
        <h2>Disputes</h2>
        <table>
          <thead>
            <tr>
              <th>Task ID</th>
              <th>Mode</th>
              <th>Opened By</th>
              <th>Basescan Tx</th>
            </tr>
          </thead>
          <tbody>
            {activity.disputes.length === 0 ? (
              <tr>
                <td colSpan={4} className="muted">
                  Keine Disputes gefunden.
                </td>
              </tr>
            ) : (
              activity.disputes.map((d, idx) => (
                <tr key={`${d.taskId}-${d.txHash}-${idx}`}>
                  <td className="mono">#{d.taskId}</td>
                  <td>{d.mode}</td>
                  <td className="mono">
                    <a
                      href={basescanAddressUrl(d.openedBy)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {shortHex(d.openedBy)} ↗
                    </a>
                  </td>
                  <td className="mono">
                    <a href={basescanTxUrl(d.txHash)} target="_blank" rel="noreferrer">
                      {shortHex(d.txHash)} ↗
                    </a>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="section">
        <h2>Liefer-Hashes (Deliveries)</h2>
        <table>
          <thead>
            <tr>
              <th>Task ID</th>
              <th>Mode</th>
              <th>Work Hash</th>
              <th>Won</th>
              <th>Basescan Tx</th>
            </tr>
          </thead>
          <tbody>
            {activity.deliveries.length === 0 ? (
              <tr>
                <td colSpan={5} className="muted">
                  Keine Lieferungen gefunden.
                </td>
              </tr>
            ) : (
              activity.deliveries.map((del, idx) => (
                <tr key={`${del.taskId}-${del.workHash}-${idx}`}>
                  <td className="mono">#{del.taskId}</td>
                  <td>{del.mode}</td>
                  <td className="mono" title={del.workHash}>
                    {shortHex(del.workHash, 14, 10)}
                  </td>
                  <td>
                    {del.won === true ? "Yes" : del.won === false ? "No" : "Pending"}
                  </td>
                  <td className="mono">
                    <a href={basescanTxUrl(del.txHash)} target="_blank" rel="noreferrer">
                      {shortHex(del.txHash)} ↗
                    </a>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </main>
  );
}
