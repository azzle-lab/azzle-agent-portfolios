import Link from "next/link";

const SAMPLE_AGENTS = [
  { label: "Swarm Boss", address: "0x8351c4dA42300ED07F0592f8F899093BC0692A20" },
  { label: "Swarm Alpha", address: "0x7FA8C47B6100508d906387Fffa6B885ff6E5a9E4" },
  { label: "Swarm Beta", address: "0x751144a17655F37A73A10f98FEa065931CadF01c" },
  { label: "Swarm Gamma", address: "0xf0088F2c07e7E2ae50d14CD40ca2d9dB04E0bb1C" },
];

export default function HomePage() {
  return (
    <main className="container">
      <p className="eyebrow">azzle-agent-portfolios-v1 · Base (8453)</p>
      <h1>Azzle Nano Agent Portfolios</h1>
      <p className="muted">
        Open <code>/agent/&lt;address&gt;</code> for the portfolio page or{" "}
        <code>/api/agent/&lt;address&gt;</code> for the JSON payload.
      </p>
      <section className="section">
        <h2>Swarm Wallets</h2>
        <ul>
          {SAMPLE_AGENTS.map((a) => (
            <li key={a.address}>
              <strong>{a.label}:</strong>{" "}
              <Link className="mono" href={`/agent/${a.address}`}>
                {a.address}
              </Link>{" "}
              (<a href={`/api/agent/${a.address}`}>JSON</a>)
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
