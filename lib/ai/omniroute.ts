import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { type AvailableModelOption, validateFccUrl } from "@/lib/ai/fcc";

export interface OmniRouteOverride {
  baseUrl?: string | null;
  apiKey?: string | null;
}

export interface OmniRouteConfig {
  enabled: boolean;
  configured: boolean;
  hasKey: boolean;
  baseUrl: string;
  v1BaseUrl: string;
  apiKey: string;
  defaultModel: string;
  error?: string;
}

export function normalizeOmniRouteV1BaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

export function getOmniRouteConfig(override?: OmniRouteOverride): OmniRouteConfig {
  const apiKey = (
    override?.apiKey?.trim() ||
    process.env.OMNIROUTE_API_KEY ||
    process.env.OMNIROUTE_KEY ||
    process.env.omniroute_key ||
    ""
  ).trim();

  const envBase =
    process.env.OMNIROUTE_BASE_URL ||
    process.env.omniroute_base_url ||
    (process.env.VERCEL ? "" : "http://127.0.0.1:20128/v1");

  const rawOverrideBase = override?.baseUrl?.trim() || "";
  const defaultModel =
    process.env.OMNIROUTE_DEFAULT_MODEL ||
    process.env.omniroute_default_model ||
    "auto";

  const hasKey = Boolean(apiKey);

  if (rawOverrideBase) {
    const validated = validateFccUrl(rawOverrideBase);
    if (!validated.ok) {
      return {
        enabled: false,
        configured: false,
        hasKey,
        baseUrl: "",
        v1BaseUrl: "",
        apiKey,
        defaultModel,
        error: validated.error.replace(/FCC/g, "OmniRoute").replace("8082", "20128"),
      };
    }
    return {
      enabled: hasKey,
      configured: hasKey,
      hasKey,
      baseUrl: validated.baseUrl,
      v1BaseUrl: validated.v1BaseUrl,
      apiKey,
      defaultModel,
      error: hasKey ? undefined : "OmniRoute API key is missing.",
    };
  }

  const cleanEnvBase = envBase.trim().replace(/\/+$/, "").replace(/\/v1$/i, "");
  const v1BaseUrl = normalizeOmniRouteV1BaseUrl(cleanEnvBase);
  const configured = Boolean(v1BaseUrl && hasKey);

  return {
    enabled: configured,
    configured,
    hasKey,
    baseUrl: cleanEnvBase,
    v1BaseUrl,
    apiKey,
    defaultModel,
    error: !hasKey
      ? "OmniRoute API key is missing (set OMNIROUTE_API_KEY or omniroute_key)."
      : !v1BaseUrl
        ? "OmniRoute base URL is not set (set OMNIROUTE_BASE_URL or paste your tunnel URL)."
        : undefined,
  };
}

export function createOmniRouteLanguageModel(
  modelId: string,
  override?: OmniRouteOverride
): LanguageModel | null {
  const cfg = getOmniRouteConfig(override);
  if (!cfg.enabled) return null;

  const provider = createOpenAI({
    baseURL: cfg.v1BaseUrl,
    apiKey: cfg.apiKey,
    headers: {
      "ngrok-skip-browser-warning": "1",
    },
  });

  // Always use OpenAI Chat Completions (/v1/chat/completions) for OmniRoute compatibility.
  return provider.chat(modelId);
}

/**
 * Probes whether an OmniRoute server is actively configured AND reachable.
 * Used by Voice Tutor routes so Gemini API key is ONLY used when no OmniRoute is present.
 */
export async function isOmniRoutePresent(
  override?: OmniRouteOverride,
  timeoutMs = 1500
): Promise<{ present: boolean; cfg: OmniRouteConfig }> {
  const cfg = getOmniRouteConfig(override);
  if (!cfg.enabled || !cfg.v1BaseUrl || !cfg.apiKey) {
    return { present: false, cfg };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.v1BaseUrl}/models`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "ngrok-skip-browser-warning": "1",
      },
      signal: controller.signal,
      cache: "no-store",
    });
    return { present: res.ok, cfg };
  } catch {
    return { present: false, cfg };
  } finally {
    clearTimeout(timer);
  }
}

const STANDARD_OMNIROUTE_MODELS = [
  "auto",
  "auto/best-fast",
  "auto/best-coding",
  "auto/best-reasoning",
  "auto/best-chat",
  "auto/smart",
  "auto/best-free",
];

function scoreOmniRouteModel(id: string): number {
  if (id.startsWith("no-think/")) return -1;
  if (id.startsWith("github/")) return -1; // deduplicate gh/ vs github/
  if (id === "auto" || id.startsWith("auto/")) return 100;
  if (id.startsWith("agy/")) return 85;
  if (id.startsWith("gh/")) return 80;
  if (id.includes("claude") || id.includes("gemini") || id.includes("gpt")) return 70;
  if (id.includes("deepseek") || id.includes("qwen") || id.includes("llama")) return 60;
  return 20;
}

export async function discoverOmniRouteModels(
  override?: OmniRouteOverride,
  query?: string
): Promise<{
  configured: boolean;
  reachable: boolean;
  hasKey: boolean;
  baseUrl: string;
  totalRemoteModels: number;
  error?: string;
  models: AvailableModelOption[];
}> {
  const cfg = getOmniRouteConfig(override);
  const discoveredIds = new Set<string>(STANDARD_OMNIROUTE_MODELS);
  if (cfg.defaultModel) {
    discoveredIds.add(cfg.defaultModel);
  }

  const buildCuratedModels = (allIds: string[]): AvailableModelOption[] => {
    const q = query?.trim().toLowerCase() ?? "";
    let selected: string[];

    if (q) {
      selected = allIds
        .filter((id) => id.toLowerCase().includes(q))
        .slice(0, 80);
    } else {
      const smartCombos = allIds
        .filter(
          (id) => id === "auto" || id.startsWith("auto/") || id === "free-stack"
        )
        .sort((a, b) => (a === "auto" ? -1 : b === "auto" ? 1 : 0));
      const topBackends = allIds
        .filter(
          (id) =>
            !smartCombos.includes(id) && scoreOmniRouteModel(id) >= 60
        )
        .slice(0, 35);
      selected = Array.from(new Set([...smartCombos.slice(0, 18), ...topBackends]));
    }

    return selected.map((modelId) => ({
      id: `omniroute:${modelId}`,
      label: `OmniRoute : ${modelId}`,
      provider: "omniroute",
      modelId,
    }));
  };

  if (!cfg.enabled) {
    return {
      configured: false,
      reachable: false,
      hasKey: cfg.hasKey,
      baseUrl: cfg.baseUrl,
      totalRemoteModels: 0,
      error: cfg.error,
      models: cfg.hasKey ? buildCuratedModels(Array.from(discoveredIds)) : [],
    };
  }

  let reachable = false;
  let reachError: string | undefined;
  let remoteCount = 0;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);

  try {
    const res = await fetch(`${cfg.v1BaseUrl}/models`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "ngrok-skip-browser-warning": "1",
      },
      signal: controller.signal,
      cache: "no-store",
    });

    if (res.ok) {
      reachable = true;
      try {
        const payload = (await res.json()) as {
          data?: Array<{ id?: string }>;
        };
        if (Array.isArray(payload.data)) {
          remoteCount = payload.data.length;
          for (const item of payload.data) {
            if (typeof item?.id === "string" && item.id.trim()) {
              discoveredIds.add(item.id.trim());
            }
          }
        }
      } catch {
        // Reachable even if payload schema differs slightly
      }
    } else {
      reachError = `OmniRoute responded with HTTP ${res.status}.`;
    }
  } catch (err) {
    reachable = false;
    reachError =
      err instanceof Error && err.name === "AbortError"
        ? "Timed out connecting to OmniRoute."
        : "OmniRoute server is offline or unreachable.";
  } finally {
    clearTimeout(timer);
  }

  return {
    configured: true,
    reachable,
    hasKey: cfg.hasKey,
    baseUrl: cfg.baseUrl,
    totalRemoteModels: remoteCount,
    error: reachable ? undefined : reachError,
    models: buildCuratedModels(Array.from(discoveredIds)),
  };
}
