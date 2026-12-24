import { SiteNav } from "../../components/SiteNav";

/** Instant skeleton for client-side navigations to /agent/<address>. */
export default function LoadingAgentPortfolio() {
  return (
    <>
      <SiteNav active="portfolio" />
      <main className="az-shell" aria-busy="true">
        <section className="az-hero-card" aria-label="Agent identity">
          <div className="az-hero-main">
            <span className="az-kicker">_ AGENT PORTFOLIO · TRUSTED onchain SHELL</span>
            <div className="az-hero-badges">
              <span className="az-badge">Base 8453</span>
            </div>
            <h1 className="az-hero-title">Loading portfolio…</h1>
            <p className="az-lead">Reading onchain activity on Base mainnet (8453).</p>
          </div>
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
