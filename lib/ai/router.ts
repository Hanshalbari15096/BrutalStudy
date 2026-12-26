import { createOpenAI, openai } from "@ai-sdk/openai";
import { google } from "@ai-sdk/google";
import {
  stepCountIs,
  streamText,
  type LanguageModel,
  type ModelMessage,
  type ToolSet,
  type UIMessageChunk,
} from "ai";
import {
  createFccLanguageModel,
  getFccConfig,
  type FccOverride,
} from "@/lib/ai/fcc";
import {
  createOmniRouteLanguageModel,
  getOmniRouteConfig,
  type OmniRouteOverride,
} from "@/lib/ai/omniroute";
import { createOpenCodeLanguageModel } from "@/lib/ai/opencode";

export interface ProviderCandidate {
  provider: string;
  modelId: string;
  model: LanguageModel;
  ttftTimeoutMs: number;
}

export interface RoutedStreamSuccess {
  ok: true;
  stream: ReadableStream<UIMessageChunk>;
  providerUsed: string;
  modelId: string;
  fallbackUsed: boolean;
  serverTtftMs: number;
  providersTried: string[];
}

export interface RoutedStreamFailure {
  ok: false;
  error: string;
  providersTried: string[];
}

export type RoutedStreamResult = RoutedStreamSuccess | RoutedStreamFailure;

export interface StreamCompletionUsage {
  promptTokens: number;
  completionTokens: number;
  /** True when usage had to be estimated (provider never reported tokens). */
  estimated: boolean;
}

export interface StreamCompletionToolCall {
  name: string;
  succeeded: boolean;
}

export interface StreamCompletionResult {
  text: string;
  usage: StreamCompletionUsage;
  toolCalls: StreamCompletionToolCall[];
  finishReason?: string;
}

function normalizeUsage(usage: unknown): StreamCompletionUsage {
  const u = (usage ?? {}) as Record<string, unknown>;
  // AI SDK v5+ uses inputTokens/outputTokens; older versions promptTokens/completionTokens.
  const promptTokens = Number(u.inputTokens ?? u.promptTokens ?? 0) || 0;
  const completionTokens = Number(u.outputTokens ?? u.completionTokens ?? 0) || 0;
  const estimated = promptTokens === 0 && completionTokens === 0;
  return { promptTokens, completionTokens, estimated };
}


function resolveExplicitCandidate(
  preferredModel?: string | null,
  fccOverride?: FccOverride,
  omniOverride?: OmniRouteOverride
): ProviderCandidate | null {
  if (!preferredModel || preferredModel === "auto") return null;

  const trimmed = preferredModel.trim();
  if (trimmed.startsWith("omniroute:")) {
    const modelId = trimmed.slice(10).trim();
    if (!modelId) return null;
    const omniModel = createOmniRouteLanguageModel(modelId, omniOverride);
    if (!omniModel) return null;
    return {
      provider: "omniroute",
      modelId,
      model: omniModel,
      ttftTimeoutMs: 30000,
    };
  }

  if (trimmed.startsWith("opencode:")) {
    const modelId = trimmed.slice(9).trim();
    if (!modelId) return null;
    const opencodeModel = createOpenCodeLanguageModel(modelId);
    if (!opencodeModel) return null;
    return {
      provider: "opencode",
      modelId,
      model: opencodeModel,
      ttftTimeoutMs: 45000,
    };
  }

  if (trimmed.startsWith("fcc:")) {
    const modelId = trimmed.slice(4).trim();
    if (!modelId) return null;
    const fccModel = createFccLanguageModel(modelId, fccOverride);
    if (!fccModel) return null;
    return {
      provider: "fcc",
      modelId,
      model: fccModel,
      ttftTimeoutMs: 30000,
    };
  }

  if (trimmed.startsWith("google:") && process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    const modelId = trimmed.slice(7).trim();
    if (!modelId) return null;
    return {
      provider: "google",
      modelId,
      model: google(modelId),
      ttftTimeoutMs: 8000,
    };
  }

  if (trimmed.startsWith("openai:") && process.env.OPENAI_API_KEY) {
    const modelId = trimmed.slice(7).trim();
    if (!modelId) return null;
    return {
      provider: "openai",
      modelId,
      model: openai(modelId),
      ttftTimeoutMs: 8000,
    };
  }

  if (trimmed.startsWith("groq:") && process.env.GROQ_API_KEY) {
    const modelId = trimmed.slice(5).trim();
    if (!modelId) return null;
    const groq = createOpenAI({
      baseURL: "https://api.groq.com/openai/v1",
      apiKey: process.env.GROQ_API_KEY,
    });
    return {
      provider: "groq",
      modelId,
      model: groq(modelId),
      ttftTimeoutMs: 8000,
    };
  }

  return null;
}

export function buildProviderChain(
  preferredModel?: string | null,
  fccOverride?: FccOverride,
  omniOverride?: OmniRouteOverride
): ProviderCandidate[] {
  const candidates: ProviderCandidate[] = [];
  const seen = new Set<string>();

  const pushUnique = (c: ProviderCandidate | null) => {
    if (!c) return;
    const key = `${c.provider}:${c.modelId}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(c);
  };

  // 1. User-selected explicit model (e.g. omniroute:auto/best-coding, fcc:claude-sonnet-5-5, etc.)
  // Strictly honor explicit selections so they never silently fall back to Gemini.
  if (preferredModel && preferredModel !== "auto") {
    const explicit = resolveExplicitCandidate(
      preferredModel,
      fccOverride,
      omniOverride
    );
    if (explicit) {
      return [explicit];
    }
  }

  // 2. Primary Gemini 2.5 Flash when Gemini key is configured
  if (
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    process.env.GEMINI_API_KEY
  ) {
    pushUnique({
      provider: "google",
      modelId: "gemini-2.5-flash",
      model: google("gemini-2.5-flash"),
      ttftTimeoutMs: 8000,
    });
  }

  // 3. OmniRoute gateway fallback when OmniRoute key + URL are configured
  const omniCfg = getOmniRouteConfig(omniOverride);
  if (omniCfg.enabled) {
    const omniModel = createOmniRouteLanguageModel(
      omniCfg.defaultModel,
      omniOverride
    );
    if (omniModel) {
      pushUnique({
        provider: "omniroute",
        modelId: omniCfg.defaultModel,
        model: omniModel,
        ttftTimeoutMs: 30000,
      });
    }
  }

  // 3. Optional OpenAI fallback
  if (process.env.OPENAI_API_KEY) {
    pushUnique({
      provider: "openai",
      modelId: "gpt-4o-mini",
      model: openai("gpt-4o-mini"),
      ttftTimeoutMs: 8000,
    });
  }

  // 4. Optional Groq fallback
  if (process.env.GROQ_API_KEY) {
    const groq = createOpenAI({
      baseURL: "https://api.groq.com/openai/v1",
      apiKey: process.env.GROQ_API_KEY,
    });
    pushUnique({
      provider: "groq",
      modelId: "llama-3.3-70b-versatile",
      model: groq("llama-3.3-70b-versatile"),
      ttftTimeoutMs: 8000,
    });
  }

  // 5. FCC (free-claude-code) proxy fallback / primary when no direct keys are set
  const fccCfg = getFccConfig(fccOverride);
  if (fccCfg.enabled) {
    const fccModel = createFccLanguageModel(fccCfg.defaultModel, fccOverride);
    if (fccModel) {
      pushUnique({
        provider: "fcc",
        modelId: fccCfg.defaultModel,
        model: fccModel,
        ttftTimeoutMs: 30000,
      });
    }
  }

  // 6. Gemini Flash Lite fallback
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    pushUnique({
      provider: "google-fallback",
      modelId: "gemini-2.5-flash-lite",
      model: google("gemini-2.5-flash-lite"),
      ttftTimeoutMs: 8000,
    });
  }

  return candidates;
}

const SUBSTANTIVE_CHUNK_TYPES = new Set<string>([
  "text-start",
  "text-delta",
  "reasoning-start",
  "reasoning-delta",
  "tool-input-start",
  "tool-input-available",
  "tool-output-available",
  "start-step",
]);

function readWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function streamWithFallback(params: {
  system: string;
  messages: ModelMessage[];
  tools: ToolSet;
  maxSteps?: number;
  preferredModel?: string | null;
  fccOverride?: FccOverride;
  omniOverride?: OmniRouteOverride;
  simulatePrimaryFailure?: boolean;
  onComplete?: (result: StreamCompletionResult) => void;
}): Promise<RoutedStreamResult> {
  const {
    system,
    messages,
    tools,
    maxSteps = 5,
    preferredModel = "auto",
    fccOverride,
    omniOverride,
    simulatePrimaryFailure = false,
    onComplete,
  } = params;

  const chain = buildProviderChain(preferredModel, fccOverride, omniOverride);
  if (chain.length === 0) {
    const omniCfg = getOmniRouteConfig(omniOverride);
    const fccCfg = getFccConfig(fccOverride);
    return {
      ok: false,
      error:
        omniCfg.error ||
        fccCfg.error ||
        "No AI provider connected. Start OmniRoute (port 20128) or FCC (port 8082) and check your key/URL.",
      providersTried: [],
    };
  }

  const providersTried: string[] = [];
  let lastError = "All LLM providers failed.";

  for (let i = 0; i < chain.length; i += 1) {
    const candidate = chain[i];
    const tag = `${candidate.provider}:${candidate.modelId}`;
    providersTried.push(tag);

    if (i === 0 && simulatePrimaryFailure) {
      lastError = "Simulated primary provider failure (503/timeout).";
      console.warn(`[ai/router] ${tag} simulated failure -> falling back.`);
      continue;
    }

    const attemptStart = performance.now();
    const abortController = new AbortController();
    let isWinner = false;

    const buildCompletionResult = (event: {
      text?: string;
      steps?: Array<{ text?: string }>;
      totalUsage?: unknown;
      toolCalls?: Array<{ toolName?: string; toolCallId?: string }>;
      toolResults?: Array<{ toolCallId?: string }>;
      finishReason?: string;
    }): StreamCompletionResult => {
      const combined =
        event.text?.trim() ||
        (event.steps ?? [])
          .map((s) => s.text)
          .filter(Boolean)
          .join("\n")
          .trim();

      let usage = normalizeUsage(event.totalUsage);
      if (usage.estimated) {
        // Fall back to summing per-step usage before giving up entirely.
        const summed = (event.steps ?? []).reduce(
          (acc, step) => {
            const s = normalizeUsage((step as { usage?: unknown }).usage);
            return {
              promptTokens: acc.promptTokens + s.promptTokens,
              completionTokens: acc.completionTokens + s.completionTokens,
            };
          },
          { promptTokens: 0, completionTokens: 0 }
        );
        if (summed.promptTokens > 0 || summed.completionTokens > 0) {
          usage = { ...summed, estimated: false };
        }
      }

      const toolCalls: StreamCompletionToolCall[] = (event.toolCalls ?? []).map(
        (call) => ({
          name: String(call.toolName ?? "unknown"),
          succeeded: (event.toolResults ?? []).some(
            (r) => r.toolCallId === call.toolCallId
          ),
        })
      );

      return {
        text: combined,
        usage,
        toolCalls,
        finishReason: event.finishReason,
      };
    };

    try {
      const result = streamText({
        model: candidate.model,
        system,
        messages,
        tools,
        stopWhen: stepCountIs(maxSteps),
        abortSignal: abortController.signal,
        onFinish: (event) => {
          if (!isWinner || !onComplete) return;
          onComplete(buildCompletionResult(event as Parameters<typeof buildCompletionResult>[0]));
        },
        onAbort: () => {
          if (isWinner && onComplete) {
            onComplete({
              text: "",
              usage: { promptTokens: 0, completionTokens: 0, estimated: true },
              toolCalls: [],
            });
          }
        },
        onError: () => {
          if (isWinner && onComplete) {
            onComplete({
              text: "",
              usage: { promptTokens: 0, completionTokens: 0, estimated: true },
              toolCalls: [],
            });
          }
        },
      });

      const uiStream = result.toUIMessageStream();
      const reader = uiStream.getReader();
      const bufferedChunks: UIMessageChunk[] = [];
      let sawSubstantive = false;
      let streamFinishedEmpty = false;

      while (!sawSubstantive) {
        const readResult = await readWithTimeout(
          reader.read(),
          candidate.ttftTimeoutMs,
          tag
        );

        if (readResult.done) {
          streamFinishedEmpty = true;
          break;
        }

        const chunk = readResult.value;
        if (chunk.type === "error") {
          throw new Error(
            chunk.errorText || `${tag} emitted stream error chunk.`
          );
        }

        bufferedChunks.push(chunk);
        if (SUBSTANTIVE_CHUNK_TYPES.has(chunk.type)) {
          sawSubstantive = true;
        }
      }

      if (streamFinishedEmpty && bufferedChunks.length === 0) {
        throw new Error(`${tag} closed stream without output.`);
      }

      isWinner = true;
      const serverTtftMs = Math.round(performance.now() - attemptStart);

      const wrappedStream = new ReadableStream<UIMessageChunk>({
        async start(controller) {
          for (const chunk of bufferedChunks) {
            controller.enqueue(chunk);
          }
          try {
            while (true) {
              const next = await reader.read();
              if (next.done) {
                controller.close();
                break;
              }
              controller.enqueue(next.value);
            }
          } catch (err) {
            controller.error(err);
          }
        },
        cancel() {
          abortController.abort();
          void reader.cancel();
        },
      });

      return {
        ok: true,
        stream: wrappedStream,
        providerUsed: candidate.provider,
        modelId: candidate.modelId,
        fallbackUsed: i > 0,
        serverTtftMs,
        providersTried,
      };
    } catch (err) {
      abortController.abort();
      lastError = err instanceof Error ? err.message : String(err);
      console.warn(`[ai/router] ${tag} failed (${lastError}) -> trying fallback.`);
    }
  }

  return {
    ok: false,
    error: lastError,
    providersTried,
  };
}
