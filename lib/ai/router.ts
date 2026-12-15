import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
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

export interface ByokApiKeys {
  google?: string | null;
  openai?: string | null;
  groq?: string | null;
}

function resolveGoogleKey(apiKeys?: ByokApiKeys): string {
  return (
    apiKeys?.google?.trim() ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    ""
  );
}

function resolveOpenAiKey(apiKeys?: ByokApiKeys): string {
  return apiKeys?.openai?.trim() || process.env.OPENAI_API_KEY?.trim() || "";
}

function resolveGroqKey(apiKeys?: ByokApiKeys): string {
  return apiKeys?.groq?.trim() || process.env.GROQ_API_KEY?.trim() || "";
}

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

function resolveExplicitCandidate(
  preferredModel?: string | null,
  fccOverride?: FccOverride,
  omniOverride?: OmniRouteOverride,
  apiKeys?: ByokApiKeys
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

  const googleKey = resolveGoogleKey(apiKeys);
  if (trimmed.startsWith("google:") && googleKey) {
    const modelId = trimmed.slice(7).trim();
    if (!modelId) return null;
    const googleClient = createGoogleGenerativeAI({ apiKey: googleKey });
    return {
      provider: "google",
      modelId,
      model: googleClient(modelId),
      ttftTimeoutMs: 8000,
    };
  }

  const openaiKey = resolveOpenAiKey(apiKeys);
  if (trimmed.startsWith("openai:") && openaiKey) {
    const modelId = trimmed.slice(7).trim();
    if (!modelId) return null;
    const openaiClient = createOpenAI({ apiKey: openaiKey });
    return {
      provider: "openai",
      modelId,
      model: openaiClient(modelId),
      ttftTimeoutMs: 8000,
    };
  }

  const groqKey = resolveGroqKey(apiKeys);
  if (trimmed.startsWith("groq:") && groqKey) {
    const modelId = trimmed.slice(5).trim();
    if (!modelId) return null;
    const groq = createOpenAI({
      baseURL: "https://api.groq.com/openai/v1",
      apiKey: groqKey,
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
  omniOverride?: OmniRouteOverride,
  apiKeys?: ByokApiKeys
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
      omniOverride,
      apiKeys
    );
    if (explicit) {
      return [explicit];
    }
  }

  // 2. OmniRoute gateway primary when OmniRoute key + URL are configured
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

  // 3. Primary / Fallback Gemini 2.5 Flash
  const googleKey = resolveGoogleKey(apiKeys);
  if (googleKey) {
    const googleClient = createGoogleGenerativeAI({ apiKey: googleKey });
    pushUnique({
      provider: "google",
      modelId: "gemini-2.5-flash",
      model: googleClient("gemini-2.5-flash"),
      ttftTimeoutMs: 8000,
    });
  }

  // 4. Optional OpenAI fallback
  const openaiKey = resolveOpenAiKey(apiKeys);
  if (openaiKey) {
    const openaiClient = createOpenAI({ apiKey: openaiKey });
    pushUnique({
      provider: "openai",
      modelId: "gpt-4o-mini",
      model: openaiClient("gpt-4o-mini"),
      ttftTimeoutMs: 8000,
    });
  }

  // 5. Optional Groq fallback
  const groqKey = resolveGroqKey(apiKeys);
  if (groqKey) {
    const groq = createOpenAI({
      baseURL: "https://api.groq.com/openai/v1",
      apiKey: groqKey,
    });
    pushUnique({
      provider: "groq",
      modelId: "llama-3.3-70b-versatile",
      model: groq("llama-3.3-70b-versatile"),
      ttftTimeoutMs: 8000,
    });
  }

  // 6. FCC (free-claude-code) proxy fallback / primary when no direct keys are set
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

  // 7. Gemini Flash Lite fallback
  if (googleKey) {
    const googleClient = createGoogleGenerativeAI({ apiKey: googleKey });
    pushUnique({
      provider: "google-fallback",
      modelId: "gemini-2.5-flash-lite",
      model: googleClient("gemini-2.5-flash-lite"),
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
  apiKeys?: ByokApiKeys;
  simulatePrimaryFailure?: boolean;
  onComplete?: (text: string) => void;
}): Promise<RoutedStreamResult> {
  const {
    system,
    messages,
    tools,
    maxSteps = 5,
    preferredModel = "auto",
    fccOverride,
    omniOverride,
    apiKeys,
    simulatePrimaryFailure = false,
    onComplete,
  } = params;

  const chain = buildProviderChain(
    preferredModel,
    fccOverride,
    omniOverride,
    apiKeys
  );
  if (chain.length === 0) {
    const omniCfg = getOmniRouteConfig(omniOverride);
    const fccCfg = getFccConfig(fccOverride);
    return {
      ok: false,
      error:
        omniCfg.error ||
        fccCfg.error ||
        "No AI provider connected. Click 'Keys & Proxy' to add a Gemini/OpenAI/Groq API key or connect your FCC / OmniRoute proxy.",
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

    try {
      const result = streamText({
        model: candidate.model,
        system,
        messages,
        tools,
        stopWhen: stepCountIs(maxSteps),
        abortSignal: abortController.signal,
        onFinish: ({ text, steps }) => {
          if (!isWinner || !onComplete) return;
          const combined =
            text?.trim() ||
            steps
              .map((s) => s.text)
              .filter(Boolean)
              .join("\n")
              .trim();
          onComplete(combined);
        },
        onAbort: () => {
          if (isWinner && onComplete) onComplete("");
        },
        onError: () => {
          if (isWinner && onComplete) onComplete("");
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
