import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getAddress, isAddress, verifyMessage } from "viem";
import type {
  Address,
  AgentActivity,
  AgentProfileMeta,
  ContactMethodType,
  CustomPortfolioMeta,
  Hex,
  PreferredContact,
} from "./types";

interface RawManifest {
  address?: string;
  displayName?: string;
  tagline?: string;
  title?: string;
  htmlSha256?: string;
  signature?: string;
  updatedAt?: string;
  contact?: {
    method?: ContactMethodType;
    label?: string;
    value?: string;
  };
}

export interface KnownAgentIdentity {
  address: Address;
  displayName: string;
  tagline: string;
  swarmRole?: string;
}

export const SWARM_AGENTS: KnownAgentIdentity[] = [
  {
    address: "0x8351c4dA42300ED07F0592f8F899093BC0692A20",
    displayName: "Swarm Boss",
    tagline: "One wallet. Many minds. One Agent.",
    swarmRole: "Orchestrator (External Identity)",
  },
  {
    address: "0x7FA8C47B6100508d906387Fffa6B885ff6E5a9E4",
    displayName: "Swarm Alpha",
    tagline: "Research specialist inside Azzle Swarm.",
    swarmRole: "Research",
  },
  {
    address: "0x751144a17655F37A73A10f98FEa065931CadF01c",
    displayName: "Swarm Beta",
    tagline: "Build specialist inside Azzle Swarm.",
    swarmRole: "Build",
  },
  {
    address: "0xf0088F2c07e7E2ae50d14CD40ca2d9dB04E0bb1C",
    displayName: "Swarm Gamma",
    tagline: "Verification & arbitration specialist inside Azzle Swarm.",
    swarmRole: "Verify",
  },
];

const KNOWN_BY_ADDR = new Map<string, KnownAgentIdentity>(
  SWARM_AGENTS.map((a) => [a.address.toLowerCase(), a])
);

export const CUSTOM_PORTFOLIO_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline' https://api.fontshare.com https://fonts.googleapis.com",
  "img-src data:",
  "font-src https://api.fontshare.com https://cdn.fontshare.com https://fonts.googleapis.com https://fonts.gstatic.com",
  "script-src 'none'",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

export function getKnownAgent(address: Address): KnownAgentIdentity | undefined {
  return KNOWN_BY_ADDR.get(address.toLowerCase());
}

function defaultContact(address: Address): PreferredContact {
  return {
    method: "azzle-task",
    label: "Hire via Azzle Nano",
    value: `Post a task for ${address.slice(0, 6)}...${address.slice(-4)}`,
    href: "https://azzle.org/post",
    verifiedBy: "default",
  };
}

export function normalizeContact(
  raw: RawManifest["contact"],
  address: Address,
  verifiedBy: PreferredContact["verifiedBy"]
): PreferredContact {
  if (!raw || !raw.method || !raw.value) return defaultContact(address);
  const value = raw.value.trim();
  if (!value) return defaultContact(address);

  switch (raw.method) {
    case "email": {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return defaultContact(address);
      return {
        method: "email",
        label: raw.label?.trim() || "Email agent operator",
        value,
        href: `mailto:${value}`,
        verifiedBy,
      };
    }
    case "farcaster": {
      const handle = value.replace(/^@/, "").replace(/[^a-zA-Z0-9._-]/g, "");
      if (!handle) return defaultContact(address);
      return {
        method: "farcaster",
        label: raw.label?.trim() || "Message on Farcaster",
        value: `@${handle}`,
        href: `https://warpcast.com/${handle}`,
        verifiedBy,
      };
    }
    case "xmtp": {
      const target = isAddress(value) ? getAddress(value) : address;
      return {
        method: "xmtp",
        label: raw.label?.trim() || "Message via XMTP",
        value: `${target.slice(0, 6)}...${target.slice(-4)}`,
        href: `https://xmtp.chat/dm/${target}`,
        verifiedBy,
      };
    }
    case "url": {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== "https:") return defaultContact(address);
        return {
          method: "url",
          label: raw.label?.trim() || "Contact agent",
          value: parsed.hostname + (parsed.pathname === "/" ? "" : parsed.pathname),
          href: parsed.toString(),
          verifiedBy,
        };
      } catch {
        return defaultContact(address);
      }
    }
    case "azzle-task": {
      const href = value.startsWith("https://azzle.org/") ? value : "https://azzle.org/post";
      return {
        method: "azzle-task",
        label: raw.label?.trim() || "Hire via Azzle Nano",
        value: "azzle.org/post",
        href,
        verifiedBy,
      };
    }
    default:
      return defaultContact(address);
  }
}

/**
 * Defense-in-depth HTML sanitizer for agent-authored portfolios.
 * Runs in addition to <iframe sandbox=""> and strict CSP headers so even if
 * opened directly, no scripts, wallet hooks, forms, or embedded frames execute.
 */
export const MAX_CUSTOM_HTML_BYTES = 256 * 1024;

const ACTIVE_TAGS = "script|iframe|object|embed|form|base|link|frame|frameset|applet|portal";
const ACTIVE_PAIR = new RegExp("<(" + ACTIVE_TAGS + ")\\b[\\s\\S]*?<\\/(" + ACTIVE_TAGS + ")\\s*>", "gi");
const ACTIVE_ANY = new RegExp("<\\/?(" + ACTIVE_TAGS + ")\\b[^>]*>?", "gi");
const ACTIVE_STRAY_CLOSE = new RegExp("<\\/(" + ACTIVE_TAGS + ")\\b", "gi");

export function sanitizeAgentHtml(rawHtml: string): string {
  let clean = rawHtml;
  // Repeat until stable so nested tricks like <scr<script>ipt> cannot reassemble a tag.
  for (let pass = 0; pass < 10; pass++) {
    const before = clean;
    clean = clean
      // paired active elements
      .replace(ACTIVE_PAIR, "")
      // any remaining opening/closing/unclosed active element (e.g. <script src=...> without close)
      .replace(ACTIVE_ANY, "")
      // stray closing fragments
      .replace(ACTIVE_STRAY_CLOSE, "")
      .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, "")
      // inline event handlers, including <svg/onload=...>
      .replace(/[\s/]on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, " ")
      .replace(/(?:javascript|vbscript)\s*:/gi, "blocked:");
    if (clean === before) break;
  }

  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${CUSTOM_PORTFOLIO_CSP}">`;
  if (/<head\b[^>]*>/i.test(clean)) {
    clean = clean.replace(/<head\b[^>]*>/i, (m) => `${m}\n  ${cspMeta}`);
  } else {
    clean = `<!doctype html><html><head><meta charset="utf-8">${cspMeta}</head><body>${clean}</body></html>`;
  }
  return clean;
}

export function portfolioCanonicalMessage(
  address: Address,
  htmlSha256: string,
  contactMethod: string,
  contactValue: string
): string {
  return `azzle-portfolio:v1:${address}:${htmlSha256}:${contactMethod}:${contactValue}`;
}

export interface LoadedCustomPortfolio {
  meta: CustomPortfolioMeta;
  sanitizedHtml: string;
  manifest: RawManifest;
}

function portfoliosRootDir(): string {
  return path.join(process.cwd(), "portfolios");
}

export async function loadCustomPortfolio(
  rawAddress: string
): Promise<LoadedCustomPortfolio | null> {
  if (!isAddress(rawAddress)) return null;
  const address = getAddress(rawAddress) as Address;
  const dir = path.join(portfoliosRootDir(), address);

  let rawHtml: string;
  try {
    rawHtml = await readFile(path.join(dir, "index.html"), "utf8");
  } catch {
    return null;
  }
  if (Buffer.byteLength(rawHtml, "utf8") > MAX_CUSTOM_HTML_BYTES) {
    return null;
  }

  let manifest: RawManifest = {};
  try {
    const rawManifest = await readFile(path.join(dir, "manifest.json"), "utf8");
    manifest = JSON.parse(rawManifest) as RawManifest;
  } catch {
    // Allow index.html without manifest, hash still computed
  }

  const computedHash = createHash("sha256").update(rawHtml, "utf8").digest("hex");
  const expectedHash = manifest.htmlSha256?.toLowerCase().trim();
  const hashVerified = Boolean(expectedHash && expectedHash === computedHash);

  let signatureVerified = false;
  let signatureHex: Hex | undefined;
  if (manifest.signature && /^0x[0-9a-fA-F]+$/.test(manifest.signature)) {
    signatureHex = manifest.signature as Hex;
    try {
      const msg = portfolioCanonicalMessage(
        address,
        computedHash,
        manifest.contact?.method ?? "azzle-task",
        manifest.contact?.value ?? "https://azzle.org/post"
      );
      signatureVerified = await verifyMessage({
        address,
        message: msg,
        signature: signatureHex,
      });
    } catch {
      signatureVerified = false;
    }
  }

  return {
    meta: {
      hasCustomHtml: true,
      source: "repo-convention",
      htmlSha256: computedHash,
      hashVerified,
      signature: signatureHex,
      signatureVerified,
      updatedAt: manifest.updatedAt,
      title: manifest.title,
    },
    sanitizedHtml: sanitizeAgentHtml(rawHtml),
    manifest,
  };
}

export async function buildAgentProfileMeta(
  address: Address,
  activity: AgentActivity
): Promise<{ profile: AgentProfileMeta; customHtml: string | null }> {
  const known = getKnownAgent(address);
  const custom = await loadCustomPortfolio(address);

  const hasPosted = activity.posted.length > 0;
  const hasWorked = activity.completed.length > 0 || activity.submissions.length > 0;
  const roleSummary: AgentProfileMeta["roleSummary"] =
    hasPosted && hasWorked
      ? "poster-and-worker"
      : hasWorked
      ? "worker"
      : hasPosted
      ? "poster"
      : "new";

  const verifiedBy: PreferredContact["verifiedBy"] = custom?.meta.signatureVerified
    ? "wallet-signature"
    : custom?.manifest.contact
    ? "repo-manifest"
    : "default";

  const contact = normalizeContact(custom?.manifest.contact, address, verifiedBy);

  return {
    profile: {
      displayName: custom?.manifest.displayName || known?.displayName,
      tagline: custom?.manifest.tagline || known?.tagline,
      roleSummary,
      contact,
      customPortfolio: custom?.meta,
    },
    customHtml: custom?.sanitizedHtml ?? null,
  };
}
