import { createPublicClient, fallback, http, parseAbi } from "viem";
import { base } from "viem/chains";
import type { Address, TaskScopeSummary } from "./types";
import { DEFAULT_RPC_URL, FALLBACK_RPC_URL } from "./indexer";

export const TASK_SCOPE_REGISTRY_V2: Address =
  "0x97FaF81D5c29D45cF18e56CE9BaabB6E1F840949";

const SCOPE_ABI = parseAbi([
  "function scopeOf(uint256 taskId) view returns (string)",
]);

function makeClient() {
  const rpcUrl = process.env.BASE_RPC_URL || DEFAULT_RPC_URL;
  const transports =
    rpcUrl === FALLBACK_RPC_URL
      ? [http(rpcUrl, { timeout: 10_000 })]
      : [http(rpcUrl, { timeout: 10_000 }), http(FALLBACK_RPC_URL, { timeout: 10_000 })];
  return createPublicClient({
    chain: base,
    transport: fallback(transports, { rank: false }),
  });
}

function parseScopeText(taskId: string, raw: string): TaskScopeSummary | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const subtask = typeof parsed.subtask === "string" ? parsed.subtask : undefined;
    const masterScope = typeof parsed.masterScope === "string" ? parsed.masterScope : undefined;
    const master = typeof parsed.master === "string" ? parsed.master : undefined;
    const experiment = typeof parsed.experiment === "string" ? parsed.experiment : undefined;
    const explicitTitle = typeof parsed.title === "string" ? parsed.title : undefined;

    let title = explicitTitle;
    if (!title && masterScope && subtask) {
      title = `${masterScope} — ${subtask}`;
    } else if (!title && subtask) {
      title = subtask;
    } else if (!title && masterScope) {
      title = masterScope;
    } else if (!title && typeof parsed.task === "string") {
      title = parsed.task.slice(0, 72) + (parsed.task.length > 72 ? "..." : "");
    }

    if (!title) return null;
    return {
      taskId,
      title,
      master,
      subtask,
      experiment,
    };
  } catch {
    return {
      taskId,
      title: trimmed.slice(0, 72) + (trimmed.length > 72 ? "..." : ""),
    };
  }
}

/**
 * Read-only lookup of human-readable task scopes from TaskScopeRegistryV2.
 * Fails gracefully per task so a missing scope never breaks portfolio rendering.
 */
export async function fetchTaskScopes(
  taskIds: string[],
  maxTasks = 24
): Promise<Record<string, TaskScopeSummary>> {
  const unique = Array.from(new Set(taskIds))
    .sort((a, b) => Number(b) - Number(a))
    .slice(0, maxTasks);

  if (unique.length === 0) return {};

  const client = makeClient();
  const out: Record<string, TaskScopeSummary> = {};

  await Promise.all(
    unique.map(async (id) => {
      try {
        const raw = await client.readContract({
          address: TASK_SCOPE_REGISTRY_V2,
          abi: SCOPE_ABI,
          functionName: "scopeOf",
          args: [BigInt(id)],
        });
        const summary = parseScopeText(id, raw);
        if (summary) out[id] = summary;
      } catch {
        // Ignore missing/unreadable scope
      }
    })
  );

  return out;
}
