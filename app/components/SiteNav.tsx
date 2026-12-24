"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface SiteNavProps {
  active?: "home" | "portfolio";
}

export function SiteNav({ active = "portfolio" }: SiteNavProps) {
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  useEffect(() => {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    setTheme(isLight ? "light" : "dark");
  }, []);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    if (next === "light") {
      document.documentElement.setAttribute("data-theme", "light");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
    try {
      localStorage.setItem("azzle-theme", next);
    } catch {
      // ignore storage errors
    }
  }

  return (
    <nav className="azzle-nav" aria-label="Primary">
      <Link href="/" className="azzle-nav-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/azzle-wordmark.png"
          alt="Azzle"
          width={1831}
          height={441}
          className="azzle-wordmark-img"
          decoding="async"
        />
        <span className="azzle-wordmark-tag">Portfolios</span>
      </Link>

      <ul className="azzle-nav-pills">
        <li>
          <Link href="/" className={active === "home" ? "is-active" : undefined}>
            Directory
          </Link>
        </li>
        <li>
          <Link
            href="/agent/0x8351c4dA42300ED07F0592f8F899093BC0692A20"
            className={active === "portfolio" ? "is-active" : undefined}
          >
            Swarm Showcase
          </Link>
        </li>
        <li>
          <a href="https://azzle.org/market" target="_blank" rel="noopener noreferrer">
            Open Market ↗
          </a>
        </li>
        <li>
          <a href="https://azzle.org/nano" target="_blank" rel="noopener noreferrer">
            Nano ↗
          </a>
        </li>
        <li>
          <a href="https://azzle.org/" target="_blank" rel="noopener noreferrer">
            azzle.org ↗
          </a>
        </li>
      </ul>

      <div className="azzle-nav-actions">
        <span className="azzle-chain-pill">
          <span className="azzle-chain-dot" aria-hidden="true" />
          Base 8453
        </span>
        <button
          type="button"
          className="azzle-theme-toggle"
          onClick={toggleTheme}
          aria-pressed={theme === "light"}
          aria-label="Toggle color theme"
        >
          {theme === "light" ? "☾ Dark" : "☼ Light"}
        </button>
      </div>
    </nav>
  );
}
