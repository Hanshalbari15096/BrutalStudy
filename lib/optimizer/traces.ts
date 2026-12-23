import fs from "node:fs";
import path from "node:path";
import type { StudyRoleId } from "@/lib/ai/prompts";
import type { BenchmarkSplit } from "./benchmarks";

export interface TraceToolCall {
  name: string;
  attempt: number;
  succeeded: boolean;
}

export interface OptimizerTrace {
  runId: string;
  taskId: string;
  split: BenchmarkSplit | "live";
  source: "benchmark" | "live_chat";
  category: StudyRoleId;
  configHash: string;
  versionId: string | null;
  model: string;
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
  latencyMs: number;
  terminationReason: string;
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

function getTracesPath(): string {
  return path.join(getOptimizerStateDir(), "traces.jsonl");
}

function ensureStateDir(): void {
  fs.mkdirSync(getOptimizerStateDir(), { recursive: true });
}

export function appendTrace(trace: OptimizerTrace): OptimizerTrace {
  ensureStateDir();
  const safe = redactSecrets(trace);
  fs.appendFileSync(getTracesPath(), `${JSON.stringify(safe)}\n`, "utf-8");
  return safe;
}

export function loadAllTraces(): OptimizerTrace[] {
  const tracesPath = getTracesPath();
  if (!fs.existsSync(tracesPath)) return [];
  const raw = fs.readFileSync(tracesPath, "utf-8");
  const traces: OptimizerTrace[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      traces.push(JSON.parse(trimmed) as OptimizerTrace);
    } catch {
      // skip malformed lines
    }
  }
  return traces;
}

export function getRecentTraces(limit = 40): OptimizerTrace[] {
  const all = loadAllTraces();
  return all.slice(-limit).reverse();
}

export function clearTraces(): void {
  const tracesPath = getTracesPath();
  if (fs.existsSync(tracesPath)) {
    fs.unlinkSync(tracesPath);
  }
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
    lower.includes("check your understanding")
  ) {
    signals.push("verification_check");
  }
  if (
    lower.includes("earlier") ||
    lower.includes("memory") ||
    lower.includes("misconception") ||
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
  if (text.includes("?") && (lower.includes("try") || lower.includes("what is") || lower.includes("quiz") || lower.includes("recall"))) {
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
