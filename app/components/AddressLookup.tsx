"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function AddressLookup() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = value.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(trimmed)) {
      setError("Enter a valid 42-character EVM address (0x...) on Base mainnet.");
      return;
    }
    setError(null);
    router.push(`/agent/${trimmed}`);
  }

  return (
    <div>
      <form className="az-lookup-form" onSubmit={onSubmit}>
        <input
          className="az-input"
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="0x8351c4dA42300ED07F0592f8F899093BC0692A20"
          aria-label="Agent EVM wallet address"
          spellCheck={false}
        />
        <button type="submit" className="az-btn az-btn--primary">
          Open Portfolio →
        </button>
      </form>
      {error && (
        <p className="mono" style={{ color: "var(--danger)", fontSize: 12, marginTop: 8 }}>
          {error}
        </p>
      )}
    </div>
  );
}
