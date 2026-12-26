/**
 * Real per-model token pricing for BrutalStudy's optimizer cost accounting.
 *
 * PS02 grades token consumption and optimization cost, so every LLM call —
 * agent benchmark execution, meta-optimizer, diagnoser, judge, and live chat —
 * must report actual provider-returned token counts priced against this map.
 *
 * Prices are USD per 1,000,000 tokens (input, output) as published by each
 * provider (approximate standard-tier pricing; update when providers change).
 */
export interface ModelPricing {
  /** USD per 1M input (prompt) tokens. */
  inputUsdPer1M: number;
  /** USD per 1M output (completion) tokens. */
  outputUsdPer1M: number;
  /** Human-readable publisher note for the report. */
  note?: string;
}

const PRICING_TABLE_USD_PER_1M: Array<{
  /** Lowercased substring matched against the model id. */
  match: string;
  pricing: ModelPricing;
}> = [
  { match: "gemini-2.5-flash-lite", pricing: { inputUsdPer1M: 0.1, outputUsdPer1M: 0.4, note: "Google published list price" } },
  { match: "gemini-2.5-flash", pricing: { inputUsdPer1M: 0.3, outputUsdPer1M: 2.5, note: "Google published list price" } },
  { match: "gemini-2.0-flash-lite", pricing: { inputUsdPer1M: 0.075, outputUsdPer1M: 0.3 } },
  { match: "gemini-2.0-flash", pricing: { inputUsdPer1M: 0.1, outputUsdPer1M: 0.4 } },
  { match: "gpt-4o-mini", pricing: { inputUsdPer1M: 0.15, outputUsdPer1M: 0.6, note: "OpenAI published list price" } },
  { match: "gpt-4o", pricing: { inputUsdPer1M: 2.5, outputUsdPer1M: 10 } },
  { match: "gpt-5-mini", pricing: { inputUsdPer1M: 0.25, outputUsdPer1M: 2 } },
  { match: "gpt-5", pricing: { inputUsdPer1M: 1.25, outputUsdPer1M: 10 } },
  { match: "llama-3.3-70b", pricing: { inputUsdPer1M: 0.59, outputUsdPer1M: 0.79, note: "Groq published list price" } },
  { match: "llama-3.1-8b", pricing: { inputUsdPer1M: 0.05, outputUsdPer1M: 0.08, note: "Groq published list price" } },
  { match: "claude-sonnet", pricing: { inputUsdPer1M: 3, outputUsdPer1M: 15, note: "Anthropic published list price" } },
  { match: "claude-haiku", pricing: { inputUsdPer1M: 0.8, outputUsdPer1M: 4 } },
  { match: "deepseek-chat", pricing: { inputUsdPer1M: 0.27, outputUsdPer1M: 1.1 } },
];

/** Fallback blended price used only when the model is unknown. */
export const DEFAULT_BLENDED_PRICING: ModelPricing = {
  inputUsdPer1M: 0.3,
  outputUsdPer1M: 1.25,
  note: "Unknown model — blended fallback rate",
};

export function resolveModelPricing(modelId: string | null | undefined): ModelPricing {
  if (!modelId) return DEFAULT_BLENDED_PRICING;
  const id = modelId.toLowerCase();
  for (const entry of PRICING_TABLE_USD_PER_1M) {
    if (id.includes(entry.match)) return entry.pricing;
  }
  return DEFAULT_BLENDED_PRICING;
}

export interface TokenCostResult {
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  pricing: ModelPricing;
  /** True when tokens were provider-reported rather than estimated. */
  tokensEstimated: boolean;
}

/**
 * Computes the real USD cost of one LLM call from actual token counts.
 * When the provider did not report usage (or the call failed before any
 * output), pass `estimatedFromText` inputs to get a clearly-flagged estimate.
 */
export function computeCallCostUsd(params: {
  modelId: string | null | undefined;
  promptTokens: number;
  completionTokens: number;
  tokensEstimated?: boolean;
}): TokenCostResult {
  const pricing = resolveModelPricing(params.modelId);
  const promptTokens = Math.max(0, Math.round(params.promptTokens || 0));
  const completionTokens = Math.max(0, Math.round(params.completionTokens || 0));
  const costUsd = Number(
    (
      (promptTokens / 1_000_000) * pricing.inputUsdPer1M +
      (completionTokens / 1_000_000) * pricing.outputUsdPer1M
    ).toFixed(8)
  );
  return {
    promptTokens,
    completionTokens,
    costUsd,
    pricing,
    tokensEstimated: Boolean(params.tokensEstimated),
  };
}

/**
 * Rough char/4 token estimator — ONLY for the fallback path where a provider
 * response died before reporting usage. Results are always flagged via
 * `tokensEstimated` so reports can disclose estimates honestly.
 */
export function estimateTokensFromText(text: string): number {
  return Math.ceil((text || "").length / 4);
}
