/**
 * Shared LLM access for the PS02 optimizer (meta layer).
 *
 * Every optimizer LLM call — diagnoser, meta-optimizer proposals, and the
 * LLM-as-a-Judge — flows through `runOptimizerLlmCall` so that:
 *   1. tokens & USD cost are captured from provider-returned usage and
 *      priced via the real pricing map (never $0),
 *   2. every call is recorded to the optimization-overhead ledger so the
 *      PS02 report can separate *agent inference cost* from
 *      *optimization overhead cost*.
 */
import { generateText, type LanguageModel } from "ai";
import { buildProviderChain } from "@/lib/ai/router";
import { computeCallCostUsd } from "./pricing";
import { getOptimizerStorage, type MetaUsageRecord } from "./storage";

export type OptimizerPhase = MetaUsageRecord["phase"];

export interface OptimizerLlmResult {
  ok: boolean;
  text: string;
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  tokensEstimated: boolean;
  error?: string;
}

function normalizeUsage(usage: unknown): { promptTokens: number; completionTokens: number } {
  const u = (usage ?? {}) as Record<string, unknown>;
  // AI SDK v5+ uses inputTokens/outputTokens; older versions promptTokens/completionTokens.
  const promptTokens = Number(u.inputTokens ?? u.promptTokens ?? 0) || 0;
  const completionTokens = Number(u.outputTokens ?? u.completionTokens ?? 0) || 0;
  return { promptTokens, completionTokens };
}

/** Resolves the language model used for optimizer meta-calls (diagnose/propose/judge). */
export function resolveOptimizerLlm(): {
  model: LanguageModel;
  modelId: string;
  provider: string;
} | null {
  const chain = buildProviderChain(
    process.env.OPTIMIZER_META_MODEL?.trim() || "auto",
    undefined,
    undefined
  );
  const head = chain[0];
  if (!head) return null;
  return { model: head.model, modelId: head.modelId, provider: head.provider };
}

export function isOptimizerLlmAvailable(): boolean {
  return resolveOptimizerLlm() !== null;
}

export async function runOptimizerLlmCall(params: {
  phase: OptimizerPhase;
  purpose: string;
  prompt: string;
  system?: string;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}): Promise<OptimizerLlmResult> {
  const resolved = resolveOptimizerLlm();
  if (!resolved) {
    return {
      ok: false,
      text: "",
      modelId: "none",
      promptTokens: 0,
      completionTokens: 0,
      costUsd: 0,
      tokensEstimated: true,
      error: "No AI provider configured for optimizer meta-calls.",
    };
  }

  const controller = new AbortController();
  const timeoutMs = params.timeoutMs ?? 60_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const result = await generateText({
      model: resolved.model,
      system: params.system,
      prompt: params.prompt,
      temperature: params.temperature ?? 0.2,
      maxOutputTokens: params.maxOutputTokens ?? 2000,
      abortSignal: controller.signal,
    });

    const { promptTokens, completionTokens } = normalizeUsage(result.usage);
    const cost = computeCallCostUsd({
      modelId: resolved.modelId,
      promptTokens,
      completionTokens,
    });

    await recordMetaUsage({
      phase: params.phase,
      model: resolved.modelId,
      purpose: params.purpose,
      promptTokens: cost.promptTokens,
      completionTokens: cost.completionTokens,
      costUsd: cost.costUsd,
      tokensEstimated: cost.tokensEstimated,
      createdAt: new Date().toISOString(),
    });

    return {
      ok: true,
      text: result.text ?? "",
      modelId: resolved.modelId,
      promptTokens: cost.promptTokens,
      completionTokens: cost.completionTokens,
      costUsd: cost.costUsd,
      tokensEstimated: false,
    };
  } catch (err) {
    // Attempt a flagged estimate for the prompt we tried to send, so overhead
    // accounting still reflects the *attempt* cost honestly.
    const promptTokens = Math.ceil(params.prompt.length / 4);
    const cost = computeCallCostUsd({
      modelId: resolved.modelId,
      promptTokens,
      completionTokens: 0,
      tokensEstimated: true,
    });
    await recordMetaUsage({
      phase: params.phase,
      model: resolved.modelId,
      purpose: `${params.purpose} (failed)`,
      promptTokens: cost.promptTokens,
      completionTokens: 0,
      costUsd: cost.costUsd,
      tokensEstimated: true,
      createdAt: new Date().toISOString(),
    }).catch(() => undefined);

    return {
      ok: false,
      text: "",
      modelId: resolved.modelId,
      promptTokens: cost.promptTokens,
      completionTokens: 0,
      costUsd: cost.costUsd,
      tokensEstimated: true,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Robust JSON extraction from an LLM response (handles ```json fences,
 * leading prose, and trailing commentary).
 */
export function extractJsonFromLlmText(text: string): unknown | null {
  if (!text) return null;
  let candidate = text.trim();

  const fenceMatch = candidate.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) {
    candidate = fenceMatch[1].trim();
  }

  const firstBrace = candidate.search(/[{[]/);
  if (firstBrace > 0) {
    candidate = candidate.slice(firstBrace);
  }

  // Trim trailing prose after the last balanced closing bracket.
  const lastCurly = candidate.lastIndexOf("}");
  const lastSquare = candidate.lastIndexOf("]");
  const last = Math.max(lastCurly, lastSquare);
  if (last >= 0 && last < candidate.length - 1) {
    candidate = candidate.slice(0, last + 1);
  }

  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

async function recordMetaUsage(usage: MetaUsageRecord): Promise<void> {
  try {
    await getOptimizerStorage().appendMetaUsage(usage);
  } catch {
    // Never fail an optimizer run because overhead accounting could not persist.
  }
}
