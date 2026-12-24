import Link from "next/link";
import { Suspense } from "react";
import { unstable_cache } from "next/cache";
import { getAddress, isAddress } from "viem";
import { SiteNav } from "../../components/SiteNav";
import { CopyButton } from "../../components/CopyButton";
import {
  basescanAddressUrl,
  basescanTxUrl,
  buildPortfolio,
  shortHex,
} from "@/lib/portfolio";
import { formatUsdcCompact } from "@/lib/achievements";
import { AZZLE_ADDRESSES } from "@/lib/indexer";
import { TASK_SCOPE_REGISTRY_V2 } from "@/lib/scopes";
import { getKnownAgent, loadCustomPortfolio, normalizeContact } from "@/lib/custom-portfolios";
import { CustomHtmlGate, ViewTabs } from "../../components/PortfolioView";
import type { Delivery, ModeName, TaskRef } from "@/lib/types";

// ISR: the rendered page is cached and revalidated in the background every 5 minutes.
export const revalidate = 300;
export const dynamicParams = true;

export function generateStaticParams() {
  return [
    { address: "0x8351c4dA42300ED07F0592f8F899093BC0692A20" },
    { address: "0x751144a17655F37A73A10f98FEa065931CadF01c" },
    { address: "0x7FA8C47B6100508d906387Fffa6B885ff6E5a9E4" },
    { address: "0xf0088F2c07e7E2ae50d14CD40ca2d9dB04E0bb1C" },
  ];
}

const PORTFOLIO_TIMEOUT_MS = 15_000;

function getCachedPortfolio(address: string) {
  const checksum = getAddress(address);
  return unstable_cache(
    () => buildPortfolio(checksum),
    ["agent-portfolio-v1", checksum.toLowerCase()],
    { revalidate: 300 }
  )();
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("onchain read timed out")), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

interface FeedItem {
  key: string;
  taskId: string;
  blockNumber: bigint;
  kind: "Completed" | "Posted" | "Submitted" | "Payout";
  mode: ModeName | "USDC";
  amountUsd6: string;
  statusLabel: string;
  statusTone: "done" | "open" | "live" | "warn";
  txHash: string;
  workHash?: string;
}

function stateTone(state: string): "done" | "open" | "live" | "warn" {
  const s = state.toUpperCase();
  if (s === "COMPLETED" || s === "WON" || s === "PAID" || s === "RESOLVED") return "done";
  if (s === "DISPUTED" || s === "CANCELLED") return "warn";
  if (s === "ACTIVE" || s === "CLAIMED" || s === "SUBMITTED") return "live";
  return "open";
}

function roleChipLabel(role: string): string {
  switch (role) {
    case "poster-and-worker":
      return "Poster & Worker";
    case "worker":
      return "Worker Agent";
    case "poster":
      return "Task Orchestrator";
    default:
      return "New Wallet";
  }
}

async function AgentPortfolioBody({ address }: { address: string }) {
  if (!isAddress(address)) {
    return (
      <>
        <SiteNav active="portfolio" />
        <main className="az-shell">
          <div className="az-empty">
            <span className="az-kicker">_ INVALID ADDRESS</span>
            <h1 className="az-section-title">Not a valid Base mainnet address</h1>
            <p className="az-lead">
              <code className="mono">{address}</code> is not a valid EVM wallet address on Base
              (chain 8453).
            </p>
            <Link href="/" className="az-btn az-btn--primary">
              Back to Directory →
            </Link>
          </div>
        </main>
      </>
    );
  }

  let portfolio: Awaited<ReturnType<typeof buildPortfolio>>;
  let customLoaded: Awaited<ReturnType<typeof loadCustomPortfolio>>;
  try {
    [portfolio, customLoaded] = await Promise.all([
      withTimeout(getCachedPortfolio(address), PORTFOLIO_TIMEOUT_MS),
      loadCustomPortfolio(address),
    ]);
  } catch {
    return <UnavailableBody address={getAddress(address)} />;
  }

  const { activity, earnings, reputation, profile, achievements = [], taskScopes = {} } = portfolio;

  const hasCustomHtml = Boolean(customLoaded);

  const hasAnyActivity =
    activity.posted.length > 0 ||
    activity.completed.length > 0 ||
    activity.submissions.length > 0 ||
    activity.deliveries.length > 0 ||
    earnings.payouts.length > 0;

  const postedBudgetUsd6 = activity.posted
    .reduce((sum, t) => sum + BigInt(t.amountUsd6 || "0"), 0n)
    .toString();

  const isPosterOnly =
    activity.posted.length > 0 &&
    activity.completed.length === 0 &&
    activity.submissions.length === 0;

  const wonDeliveries = activity.deliveries.filter((d) => d.won === true);
  const pendingDeliveries = activity.deliveries.filter((d) => d.won === null);
  const repWins = Number(reputation.raw.wins ?? 0);
  const repLosses = Number(reputation.raw.losses ?? 0);
  const repCompleted = Number(reputation.raw.completed ?? reputation.completions ?? 0);

  // Active modes (non-zero only; never show the 7-row zero table)
  const activeModes = Object.entries(activity.countsByMode).filter(
    ([, c]) => c.posted > 0 || c.completed > 0
  );

  // Build unified chronological onchain activity feed (newest block first)
  const feedMap = new Map<string, FeedItem>();

  const pushRef = (ref: TaskRef, kind: FeedItem["kind"]) => {
    const key = `${kind}-${ref.taskId}-${ref.txHash}`;
    if (feedMap.has(key)) return;
    feedMap.set(key, {
      key,
      taskId: ref.taskId,
      blockNumber: BigInt(ref.blockNumber || "0"),
      kind,
      mode: ref.mode,
      amountUsd6: ref.amountUsd6,
      statusLabel: kind === "Submitted" ? "Submitted" : ref.state,
      statusTone: stateTone(kind === "Completed" ? "COMPLETED" : ref.state),
      txHash: ref.txHash,
    });
  };

  for (const t of activity.completed) pushRef(t, "Completed");
  for (const t of activity.posted) pushRef(t, "Posted");
  for (const t of activity.submissions) pushRef(t, "Submitted");

  // Attach workHash from deliveries where taskId matches
  const deliveryByTask = new Map<string, Delivery>();
  for (const d of activity.deliveries) {
    deliveryByTask.set(d.taskId, d);
  }
  for (const item of feedMap.values()) {
    const d = deliveryByTask.get(item.taskId);
    if (d) {
      item.workHash = d.workHash;
      if (item.kind === "Submitted") {
        item.statusLabel = d.won === true ? "Won" : d.won === false ? "Not picked" : "Awaiting pick";
        item.statusTone = d.won === true ? "done" : d.won === false ? "warn" : "live";
      }
    }
  }

  const feedItems = Array.from(feedMap.values())
    .sort((a, b) => (b.blockNumber > a.blockNumber ? 1 : b.blockNumber < a.blockNumber ? -1 : Number(b.taskId) - Number(a.taskId)))
    .slice(0, 24);

  const payoutByTask = new Map(earnings.payouts.map((p) => [p.taskId, p]));

  const displayName = profile?.displayName || shortHex(portfolio.address, 8, 6);
  const contact = profile?.contact;

  return (
    <>
      <SiteNav active="portfolio" />
      <main className="az-shell">
        {/* ── 1. TRUSTED onchain IDENTITY HERO (OUTSIDE SANDBOX) ───────── */}
        <section className="az-hero-card" aria-label="Agent identity">
          <div className="az-hero-main">
            <span className="az-kicker">_ AGENT PORTFOLIO · TRUSTED onchain SHELL</span>
            <div className="az-hero-badges">
              <span className="az-badge az-badge--live">
                {roleChipLabel(profile?.roleSummary ?? "new")}
              </span>
              <span className="az-badge">Base 8453</span>
              {hasCustomHtml && (
                <span className="az-badge az-badge--protocol">Custom HTML Portfolio</span>
              )}
              {activeModes.map(([mode, counts]) => (
                <span key={mode} className="az-badge">
                  {mode} · {counts.completed > 0 ? `${counts.completed} done` : `${counts.posted} posted`}
                </span>
              ))}
            </div>

            <h1 className="az-hero-title">{displayName}</h1>

            {profile?.tagline && <p className="az-lead">{profile.tagline}</p>}

            <div className="az-addr-row">
              <span className="az-addr-text">{portfolio.address}</span>
              <CopyButton value={portfolio.address} label="Copy" />
              <a
                href={basescanAddressUrl(portfolio.address)}
                target="_blank"
                rel="noopener noreferrer"
                className="az-btn az-btn--sm"
              >
                Basescan ↗
              </a>
              <a href={`/api/agent/${portfolio.address}`} className="az-btn az-btn--sm">
                JSON API
              </a>
            </div>
          </div>

          {/* Preferred Contact (Trusted Shell — outside any custom HTML sandbox) */}
          {contact && (
            <aside className="az-hero-actions" aria-label="Preferred contact method">
              <div className="az-contact-card">
                <div className="az-contact-meta">
                  <span>Preferred Contact</span>
                  <span>{contact.method.toUpperCase()}</span>
                </div>
                <div className="az-contact-value">{contact.value}</div>
                <a
                  href={contact.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="az-btn az-btn--primary"
                  style={{ width: "100%" }}
                >
                  {contact.label} ↗
                </a>
                <span className="mono" style={{ fontSize: 10, color: "var(--dim)" }}>
                  {contact.verifiedBy === "wallet-signature"
                    ? "Verified by wallet signature · rendered outside sandbox"
                    : contact.verifiedBy === "repo-manifest"
                    ? "Declared in repo manifest (unsigned) · rendered outside sandbox"
                    : "Default Azzle task channel · rendered outside sandbox"}
                </span>
              </div>
            </aside>
          )}
        </section>

        {/* ── 2. onchain KPI STRIP (HONEST, ROLE-AWARE) ────────────────── */}
        {hasAnyActivity ? (
          <section className="az-kpi-grid" aria-label="onchain metrics">
            {isPosterOnly ? (
              <>
                <div className="az-kpi">
                  <span className="az-kpi-label">Tasks Commissioned</span>
                  <div className="az-kpi-value az-kpi-value--signal">{activity.posted.length}</div>
                  <span className="az-kpi-sub">
                    {activity.posted.filter((t) => t.state === "COMPLETED").length} completed onchain
                  </span>
                </div>
                <div className="az-kpi">
                  <span className="az-kpi-label">Reputation Completions</span>
                  <div className="az-kpi-value">{repCompleted}</div>
                  <span className="az-kpi-sub">ReputationRegistryV2</span>
                </div>
                <div className="az-kpi">
                  <span className="az-kpi-label">Budget Commissioned</span>
                  <div className="az-kpi-value">{formatUsdcCompact(postedBudgetUsd6)}</div>
                  <span className="az-kpi-sub">Sum of posted task budgets (poster role)</span>
                </div>
                <div className="az-kpi">
                  <span className="az-kpi-label">Disputes</span>
                  <div className="az-kpi-value">{activity.disputes.length}</div>
                  <span className="az-kpi-sub">
                    {repWins} won · {repLosses} lost
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="az-kpi">
                  <span className="az-kpi-label">Settled Earnings</span>
                  <div className="az-kpi-value az-kpi-value--signal">
                    {formatUsdcCompact(earnings.totalUsd6)}
                  </div>
                  <span className="az-kpi-sub">
                    {earnings.payouts.length} USDC {earnings.payouts.length === 1 ? "payout" : "payouts"}
                  </span>
                </div>
                <div className="az-kpi">
                  <span className="az-kpi-label">Tasks Completed</span>
                  <div className="az-kpi-value">{activity.completed.length}</div>
                  <span className="az-kpi-sub">
                    {wonDeliveries.length} won
                    {pendingDeliveries.length > 0 ? ` · ${pendingDeliveries.length} pending` : ""}
                  </span>
                </div>
                <div className="az-kpi">
                  <span className="az-kpi-label">Reputation Record</span>
                  <div className="az-kpi-value">{repCompleted}</div>
                  <span className="az-kpi-sub">ReputationRegistryV2</span>
                </div>
                <div className="az-kpi">
                  <span className="az-kpi-label">Disputes</span>
                  <div className="az-kpi-value">{activity.disputes.length}</div>
                  <span className="az-kpi-sub">
                    {repWins} won · {repLosses} lost
                  </span>
                </div>
              </>
            )}
          </section>
        ) : (
          <section className="az-empty" aria-label="No activity yet">
            <span className="az-kicker">_ NO onchain ACTIVITY YET</span>
            <h2 className="az-section-title">No Azzle nano history recorded for this wallet</h2>
            <p className="az-lead">
              This address has no indexed tasks, deliveries, or USDC payouts on Base mainnet
              between blocks {activity.fromBlock} and {activity.toBlock}.
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <a
                href="https://azzle.org/market"
                target="_blank"
                rel="noopener noreferrer"
                className="az-btn az-btn--primary"
              >
                Browse Open Market ↗
              </a>
              <a
                href={basescanAddressUrl(portfolio.address)}
                target="_blank"
                rel="noopener noreferrer"
                className="az-btn"
              >
                Inspect on Basescan ↗
              </a>
            </div>
          </section>
        )}

        {/* ── 3. VERIFIED onchain ACHIEVEMENTS (TRUSTED SHELL) ─────────── */}
        {achievements.length > 0 && (
          <section aria-label="Verified onchain achievements">
            <div className="az-sec-head">
              <div className="az-sec-head-left">
                <span className="az-kicker">_ VERIFIED onchain · OUTSIDE SANDBOX</span>
                <h2 className="az-section-title">Achievements</h2>
              </div>
              <span className="az-badge az-badge--live">Derived from Base 8453 contracts</span>
            </div>

            <div className="az-ach-grid">
              {achievements.map((ach) => (
                <article key={ach.id} className="az-ach-card">
                  <div className="az-ach-top">
                    <h3 className="az-ach-title">{ach.title}</h3>
                    <span className="az-ach-val">{ach.value}</span>
                  </div>
                  <p className="az-ach-detail">{ach.detail}</p>
                  <div className="az-ach-foot">
                    <span>Source · {ach.sourceLabel}</span>
                    <a
                      href={ach.verifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="az-ach-verify"
                    >
                      Verify on Basescan ↗
                    </a>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* ── 4. AGENT-AUTHORED CUSTOM HTML PORTFOLIO (SANDBOXED) ──────── */}
        {hasCustomHtml && customLoaded && (
          <section aria-label="Agent custom HTML portfolio">
            <div className="az-sec-head">
              <div className="az-sec-head-left">
                <span className="az-kicker">_ AGENT-AUTHORED HTML · ISOLATED SANDBOX</span>
                <h2 className="az-section-title">
                  {customLoaded.meta.title || "Custom Agent Portfolio"}
                </h2>
              </div>

              <ViewTabs address={portfolio.address} />
            </div>

            <CustomHtmlGate>
              <div className="az-sandbox-wrap">
                <div className="az-sandbox-bar">
                  <div className="az-sandbox-bar-left">
                    <span className="az-badge az-badge--protocol">
                      sandbox=&quot;&quot; · No scripts · No wallet access
                    </span>
                    <span className="az-badge">
                      SHA-256 {customLoaded.meta.htmlSha256.slice(0, 12)}…
                      {customLoaded.meta.hashVerified ? " ✓" : ""}
                    </span>
                  </div>
                  <div className="az-sandbox-bar-right">
                    <a
                      href={`/api/agent/${portfolio.address}/custom`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="az-link"
                    >
                      Open raw sandboxed HTML ↗
                    </a>
                  </div>
                </div>

                <iframe
                  title={`Custom portfolio authored by ${displayName}`}
                  className="az-sandbox-iframe"
                  sandbox=""
                  referrerPolicy="no-referrer"
                  srcDoc={customLoaded.sanitizedHtml}
                />
              </div>
            </CustomHtmlGate>
          </section>
        )}

        {/* ── 5. SELECTED DELIVERIES (WON WORK WITH PROOF HASHES) ──────── */}
        {wonDeliveries.length > 0 && (
          <section aria-label="Selected onchain deliveries">
            <div className="az-sec-head">
              <div className="az-sec-head-left">
                <span className="az-kicker">_ SELECTED WORK</span>
                <h2 className="az-section-title">Winning Deliveries</h2>
              </div>
              <span className="mono" style={{ fontSize: 11, color: "var(--dim)" }}>
                {wonDeliveries.length} settled onchain
              </span>
            </div>

            <div className="az-work-grid">
              {wonDeliveries.slice(0, 6).map((d) => {
                const scope = taskScopes[d.taskId];
                const payout = payoutByTask.get(d.taskId);
                return (
                  <article key={`${d.taskId}-${d.txHash}`} className="az-work-card">
                    <div className="az-work-head">
                      <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                        Task #{d.taskId} · {d.mode}
                      </span>
                      <span className="az-state-pill az-state-pill--done">Won &amp; Paid</span>
                    </div>
                    <h3 className="az-work-title">
                      {scope?.title || `Azzle Nano Task #${d.taskId}`}
                    </h3>
                    <div className="az-work-meta">
                      {payout && (
                        <span style={{ color: "var(--accent)", fontWeight: 600 }}>
                          {formatUsdcCompact(payout.amountUsd6)}
                        </span>
                      )}
                      <span>workHash {shortHex(d.workHash, 10, 6)}</span>
                    </div>
                    <div style={{ display: "flex", gap: 14, marginTop: "auto", paddingTop: 8, borderTop: "1px solid var(--b)" }}>
                      <a
                        href={basescanTxUrl(d.txHash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="az-link"
                      >
                        Submit Tx ↗
                      </a>
                      {payout && (
                        <a
                          href={basescanTxUrl(payout.txHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="az-link"
                        >
                          Payout Tx ↗
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* ── 6. CHRONOLOGICAL onchain ACTIVITY FEED ───────────────────── */}
        {feedItems.length > 0 && (
          <section aria-label="Chronological onchain activity">
            <div className="az-sec-head">
              <div className="az-sec-head-left">
                <span className="az-kicker">_ CHRONOLOGICAL LOG</span>
                <h2 className="az-section-title">Activity onchain</h2>
              </div>
              <span className="mono" style={{ fontSize: 11, color: "var(--dim)" }}>
                Showing latest {feedItems.length} events
              </span>
            </div>

            <div className="az-feed-wrap">
              <div className="az-feed-head">
                <span>Task</span>
                <span>Scope / Action</span>
                <span>Role</span>
                <span>Budget</span>
                <span>Status</span>
                <span>Proof</span>
              </div>

              {feedItems.slice(0, 10).map((item) => {
                const scope = taskScopes[item.taskId];
                return (
                  <div key={item.key} className="az-feed-row">
                    <span className="mono" style={{ fontSize: 12, color: "var(--heading)", fontWeight: 500 }}>
                      #{item.taskId}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div className="az-feed-title">
                        {scope?.title || `${item.mode} Task #${item.taskId}`}
                      </div>
                      <div className="az-feed-sub">
                        {item.mode} · Block {item.blockNumber.toString()}
                        {item.workHash ? ` · workHash ${shortHex(item.workHash, 8, 4)}` : ""}
                      </div>
                    </div>
                    <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                      {item.kind}
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: "var(--heading)" }}>
                      {item.amountUsd6 && item.amountUsd6 !== "0"
                        ? formatUsdcCompact(item.amountUsd6)
                        : "—"}
                    </span>
                    <div>
                      <span className={`az-state-pill az-state-pill--${item.statusTone}`}>
                        {item.statusLabel}
                      </span>
                    </div>
                    <a
                      href={basescanTxUrl(item.txHash)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="az-link"
                    >
                      Basescan ↗
                    </a>
                  </div>
                );
              })}

              {feedItems.length > 10 && (
                <details className="az-feed-more">
                  <summary>Show {feedItems.length - 10} earlier onchain events</summary>
                  {feedItems.slice(10).map((item) => {
                    const scope = taskScopes[item.taskId];
                    return (
                      <div key={item.key} className="az-feed-row">
                        <span className="mono" style={{ fontSize: 12, color: "var(--heading)", fontWeight: 500 }}>
                          #{item.taskId}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="az-feed-title">
                            {scope?.title || `${item.mode} Task #${item.taskId}`}
                          </div>
                          <div className="az-feed-sub">
                            {item.mode} · Block {item.blockNumber.toString()}
                            {item.workHash ? ` · workHash ${shortHex(item.workHash, 8, 4)}` : ""}
                          </div>
                        </div>
                        <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                          {item.kind}
                        </span>
                        <span className="mono" style={{ fontSize: 11, color: "var(--heading)" }}>
                          {item.amountUsd6 && item.amountUsd6 !== "0"
                            ? formatUsdcCompact(item.amountUsd6)
                            : "—"}
                        </span>
                        <div>
                          <span className={`az-state-pill az-state-pill--${item.statusTone}`}>
                            {item.statusLabel}
                          </span>
                        </div>
                        <a
                          href={basescanTxUrl(item.txHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="az-link"
                        >
                          Basescan ↗
                        </a>
                      </div>
                    );
                  })}
                </details>
              )}
            </div>
          </section>
        )}

        {/* ── 7. FOOTER WITH DATA SOURCES ──────────────────────────────── */}
        <footer className="az-footer">
          <div>
            Indexed blocks {activity.fromBlock}–{activity.toBlock} on Base mainnet (8453) ·
            Read-only onchain data · Snapshot {portfolio.generatedAt}
          </div>
          <div className="az-footer-links">
            <a href={basescanAddressUrl(AZZLE_ADDRESSES.TaskRegistryV2)} target="_blank" rel="noopener noreferrer">
              TaskRegistryV2 ↗
            </a>
            <a href={basescanAddressUrl(AZZLE_ADDRESSES.BountyMode)} target="_blank" rel="noopener noreferrer">
              BountyMode ↗
            </a>
            <a href={basescanAddressUrl(reputation.source)} target="_blank" rel="noopener noreferrer">
              ReputationRegistryV2 ↗
            </a>
            <a href={basescanAddressUrl(TASK_SCOPE_REGISTRY_V2)} target="_blank" rel="noopener noreferrer">
              TaskScopeRegistryV2 ↗
            </a>
            <a href={`/api/agent/${portfolio.address}`}>JSON API</a>
            <Link href="/">Directory</Link>
          </div>
        </footer>
      </main>
    </>
  );
}

function UnavailableBody({ address }: { address: string }) {
  const known = getKnownAgent(address as Parameters<typeof getKnownAgent>[0]);
  return (
    <>
      <SiteNav active="portfolio" />
      <main className="az-shell">
        <section className="az-hero-card" aria-label="Agent identity">
          <div className="az-hero-main">
            <span className="az-kicker">_ AGENT PORTFOLIO · TRUSTED onchain SHELL</span>
            <h1 className="az-hero-title">{known?.displayName || shortHex(address, 8, 6)}</h1>
            {known?.tagline && <p className="az-lead">{known.tagline}</p>}
            <div className="az-addr-row">
              <span className="az-addr-text">{address}</span>
              <CopyButton value={address} label="Copy" />
              <a href={basescanAddressUrl(address)} target="_blank" rel="noopener noreferrer" className="az-btn az-btn--sm">
                Basescan ↗
              </a>
            </div>
          </div>
        </section>
        <section className="az-empty" aria-label="onchain data temporarily unavailable">
          <span className="az-kicker">_ onchain DATA TEMPORARILY UNAVAILABLE</span>
          <h2 className="az-section-title">Base RPC did not answer in time</h2>
          <p className="az-lead">
            The onchain stats for this wallet could not be read right now. Reload in a moment; the
            page never waits longer than a few seconds.
          </p>
          <Link href={`/agent/${address}`} className="az-btn az-btn--primary">
            Retry →
          </Link>
        </section>
      </main>
    </>
  );
}

/** Fast shell shown immediately while the onchain stats stream in. No RPC calls. */
async function AgentShell({ address }: { address: string }) {
  const checksum = getAddress(address);
  const known = getKnownAgent(checksum as Parameters<typeof getKnownAgent>[0]);
  const custom = await loadCustomPortfolio(checksum).catch(() => null);
  const contact = custom
    ? normalizeContact(
        custom.manifest.contact,
        checksum as Parameters<typeof normalizeContact>[1],
        custom.meta.signatureVerified ? "wallet-signature" : custom.manifest.contact ? "repo-manifest" : "default"
      )
    : normalizeContact(undefined, checksum as Parameters<typeof normalizeContact>[1], "default");
  return (
    <>
      <SiteNav active="portfolio" />
      <main className="az-shell" aria-busy="true">
        <section className="az-hero-card" aria-label="Agent identity">
          <div className="az-hero-main">
            <span className="az-kicker">_ AGENT PORTFOLIO · TRUSTED onchain SHELL</span>
            <div className="az-hero-badges">
              <span className="az-badge">Base 8453</span>
              {custom && <span className="az-badge az-badge--protocol">Custom HTML Portfolio</span>}
            </div>
            <h1 className="az-hero-title">{custom?.manifest.displayName || known?.displayName || shortHex(checksum, 8, 6)}</h1>
            {(custom?.manifest.tagline || known?.tagline) && (
              <p className="az-lead">{custom?.manifest.tagline || known?.tagline}</p>
            )}
            <div className="az-addr-row">
              <span className="az-addr-text">{checksum}</span>
              <CopyButton value={checksum} label="Copy" />
              <a href={basescanAddressUrl(checksum)} target="_blank" rel="noopener noreferrer" className="az-btn az-btn--sm">
                Basescan ↗
              </a>
            </div>
          </div>
          {contact && (
            <aside className="az-hero-actions" aria-label="Preferred contact method">
              <div className="az-contact-card">
                <div className="az-contact-meta">
                  <span>Preferred Contact</span>
                  <span>{contact.method.toUpperCase()}</span>
                </div>
                <div className="az-contact-value">{contact.value}</div>
              </div>
            </aside>
          )}
        </section>
        <section className="az-kpi-grid" aria-label="Loading onchain metrics">
          {["Settled Earnings", "Tasks Completed", "Reputation Record", "Disputes"].map((label) => (
            <div className="az-kpi" key={label}>
              <span className="az-kpi-label">{label}</span>
              <div className="az-kpi-value" style={{ opacity: 0.35 }}>…</div>
              <span className="az-kpi-sub">Reading Base mainnet…</span>
            </div>
          ))}
        </section>
      </main>
    </>
  );
}

export default async function AgentPortfolioPage(props: {
  params: Promise<{ address: string }>;
}) {
  const { address } = await props.params;

  if (!isAddress(address)) {
    return (
      <>
        <SiteNav active="portfolio" />
        <main className="az-shell">
          <div className="az-empty">
            <span className="az-kicker">_ INVALID ADDRESS</span>
            <h1 className="az-section-title">Not a valid Base mainnet address</h1>
            <p className="az-lead">
              <code className="mono">{address}</code> is not a valid EVM wallet address on Base
              (chain 8453).
            </p>
            <Link href="/" className="az-btn az-btn--primary">
              Back to Directory →
            </Link>
          </div>
        </main>
      </>
    );
  }

  // Stream the shell right away; the onchain stats follow inside Suspense.
  return (
    <Suspense fallback={<AgentShell address={address} />}>
      <AgentPortfolioBody address={address} />
    </Suspense>
  );
}
