import path from "node:path";
import type { BenchmarkSplit } from "./benchmarks";
import { getOptimizerStorage } from "./storage";

export interface TraceToolCall {
  name: string;
  attempt: number;
  succeeded: boolean;
}

export interface TraceJudgeVerdict {
  score: number;
  threshold: number;
  rationale: string;
  model: string;
}

export interface OptimizerTrace {
  runId: string;
  taskId: string;
  split: BenchmarkSplit | "live";
  source: "benchmark" | "live_chat";
  category: string;
  configHash: string;
  versionId: string | null;
  model: string;
  /** How this trace was produced: a real LLM call or the offline simulator. */
  executionMode?: "live" | "sim";
  /** True when a live run degraded to the deterministic simulator (provider unavailable/error). */
  simFallback?: boolean;
  toolCalls: TraceToolCall[];
  intermediateOutputs?: string[];
  signalsPresent: string[];
  responsePreview: string;
  outcome: "success" | "failed" | "timeout" | "error";
  passedChecks: number;
  totalChecks: number;
  failedChecks: string[];
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  /** True when token counts were estimated (provider died before reporting usage). */
  tokensEstimated?: boolean;
  latencyMs: number;
  terminationReason: string;
  /** LLM-as-a-Judge semantic-correctness verdict (live mode only). */
  judgeVerdict?: TraceJudgeVerdict | null;
  /** True when the judge was enabled but failed/timed out/unparseable — proves semantic evaluation was attempted. */
  judgeSkipped?: boolean;
  providerError?: string;
  createdAt: string;
}

const SENSITIVE_PATTERN =
  /(api[_-]?key|password|secret|token|authorization)\s*[:=]\s*["']?[^\s"']+/gi;

export function redactSecrets<T>(value: T): T {
  if (typeof value === "string") {
    return value.replace(SENSITIVE_PATTERN, "$1=<redacted>") as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item)) as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/(api[_-]?key|password|secret)/i.test(k)) {
        out[k] = "<redacted>";
      } else {
        out[k] = redactSecrets(v);
      }
    }
    return out as T;
  }
  return value;
}

export function getOptimizerStateDir(): string {
  return path.join(process.cwd(), ".optimizer");
}

export async function appendTrace(trace: OptimizerTrace): Promise<OptimizerTrace> {
  const safe = redactSecrets(trace);
  await getOptimizerStorage().appendTrace(safe);
  return safe;
}

export async function queryTraces(
  filter: import("./storage").TraceQueryFilter
): Promise<OptimizerTrace[]> {
  return getOptimizerStorage().queryTraces(filter);
}

/** Debug helper — newest traces across all splits (redacted already at write time). */
export async function getRecentTraces(limit = 40): Promise<OptimizerTrace[]> {
  const traces = await getOptimizerStorage().queryTraces({ limit: 5000 });
  return traces.slice(-limit).reverse();
}

export async function clearTraces(): Promise<void> {
  await getOptimizerStorage().clearTraces();
}

export function extractSignalsFromResponse(text: string): string[] {
  const signals: string[] = [];
  const lower = text.toLowerCase();

  if (/\$.+?\$|\$\$[\s\S]+?\$\$/.test(text)) {
    signals.push("latex_math");
  }
  if (
    lower.includes("10-second check") ||
    lower.includes("quick check") ||
    lower.includes("self-check") ||
    lower.includes("check your understanding") ||
    lower.includes("quick self-check") ||
    lower.includes("10-second verification")
  ) {
    signals.push("verification_check");
  }
  if (
    lower.includes("earlier") ||
    lower.includes("memory") ||
    lower.includes("misconception") ||
    lower.includes("previously") ||
    lower.includes("previous")
  ) {
    signals.push("memory_bridge");
  }
  if (/\bstep\s+1\b|\n1\.\s|\n###\s/i.test(text)) {
    signals.push("structured_steps");
  }
  if (lower.includes("pomodoro") || /\b25\s*m|\b50\s*m/.test(lower)) {
    signals.push("pomodoro_blocks");
  }
  if (text.includes("?") && (lower.includes("try") || lower.includes("what is") || lower.includes("quiz") || lower.includes("recall") || lower.includes("can you answer"))) {
    signals.push("active_recall_question");
  }
  if (lower.includes("rubric") || /\b\d+\s*\/\s*\d+\b/.test(text)) {
    signals.push("rubric_evidence");
  }
  if (lower.includes("fix") || lower.includes("improve") || lower.includes("rewrite")) {
    signals.push("actionable_fix");
  }
  if (lower.includes("tier 1") || lower.includes("skip")) {
    signals.push("triage_tiers");
  }
  if (lower.includes("mnemonic") || lower.includes("remember:") || lower.includes("hook")) {
    signals.push("mnemonic_hook");
  }

  return Array.from(new Set(signals));
}
