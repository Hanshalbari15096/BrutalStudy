import { createAnthropic } from "@ai-sdk/anthropic";
import type { LanguageModel } from "ai";

export interface FccOverride {
  baseUrl?: string | null;
  authToken?: string | null;
}

export interface FccConfig {
  enabled: boolean;
  baseUrl: string;
  v1BaseUrl: string;
  authToken: string;
  defaultModel: string;
  error?: string;
}

export interface AvailableModelOption {
  id: string; // e.g. "auto", "omniroute:auto/best-fast", "opencode:opencode/deepseek-v4.1-flash-free", "google:gemini-2.5-flash"
  label: string;
  provider: "auto" | "omniroute" | "opencode" | "google" | "openai" | "groq" | "fcc";
  modelId: string;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (/^127\./.test(host)) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  const match172 = host.match(/^172\.(\d+)\./);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  if (/^(fc|fd|fe80):/i.test(host)) return true;
  return false;
}

export function validateFccUrl(
  rawUrl: string,
  options: { allowLocalhost?: boolean } = {}
): { ok: true; baseUrl: string; v1BaseUrl: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return { ok: false, error: "FCC URL is empty." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid FCC URL. Include https:// or http://." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "FCC URL must start with http:// or https://." };
  }

  const allowLocalhost = options.allowLocalhost ?? !process.env.VERCEL;
  if (!allowLocalhost && isPrivateOrLocalHostname(parsed.hostname)) {
    return {
      ok: false,
      error:
        "Vercel cannot reach localhost/127.0.0.1. Expose your local FCC server via a public tunnel (e.g. cloudflared tunnel --url http://127.0.0.1:8082) and paste that https:// URL.",
    };
  }

  const normalizedBase = trimmed.replace(/\/v1$/i, "");
  const v1BaseUrl = normalizeFccV1BaseUrl(normalizedBase);
  return { ok: true, baseUrl: normalizedBase, v1BaseUrl };
}

export function normalizeFccV1BaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

export function getFccConfig(override?: FccOverride): FccConfig {
  const envBase =
    process.env.FCC_BASE_URL ||
    process.env.ANTHROPIC_BASE_URL ||
    (process.env.VERCEL ? "" : "http://127.0.0.1:8082");

  const rawOverrideBase = override?.baseUrl?.trim() || "";

  const authToken =
    override?.authToken?.trim() ||
    process.env.FCC_AUTH_TOKEN ||
    process.env.ANTHROPIC_AUTH_TOKEN ||
    "freecc";

  const defaultModel =
    process.env.FCC_DEFAULT_MODEL || "claude-sonnet-4-5";

  if (rawOverrideBase) {
    const validated = validateFccUrl(rawOverrideBase);
    if (!validated.ok) {
      return {
        enabled: false,
        baseUrl: "",
        v1BaseUrl: "",
        authToken,
        defaultModel,
        error: validated.error,
      };
    }
    return {
      enabled: true,
      baseUrl: validated.baseUrl,
      v1BaseUrl: validated.v1BaseUrl,
      authToken,
      defaultModel,
    };
  }

  const cleanEnvBase = envBase.trim().replace(/\/+$/, "").replace(/\/v1$/i, "");
  const v1BaseUrl = normalizeFccV1BaseUrl(cleanEnvBase);

  return {
    enabled: Boolean(v1BaseUrl),
    baseUrl: cleanEnvBase,
    v1BaseUrl,
    authToken,
    defaultModel,
  };
}

export function createFccLanguageModel(
  modelId: string,
  override?: FccOverride
): LanguageModel | null {
  const cfg = getFccConfig(override);
  if (!cfg.enabled) return null;

  // @ai-sdk/anthropic throws AI_InvalidArgumentError if both apiKey and authToken are set.
  const provider = createAnthropic({
    baseURL: cfg.v1BaseUrl,
    apiKey: cfg.authToken,
    headers: {
      "ngrok-skip-browser-warning": "1",
    },
  });

  return provider(modelId);
}

const STANDARD_FCC_MODELS = [
  "claude-sonnet-5-5",
  "claude-opus-5-5",
  "claude-haiku-5-5",
  "claude-fable-5-2",
  "claude-sonnet-4-5",
];

function scoreCuratedFccModel(id: string): number {
  if (id.startsWith("claude-3-freecc-no-thinking/")) return -1;
  if (!id.includes("/")) return 100;
  if (id.startsWith("anthropic/nvidia_nim/")) return 80;
  if (id.startsWith("anthropic/gemini/")) return 75;
  if (id.startsWith("anthropic/groq/")) return 70;
  if (id.startsWith("anthropic/ollama")) return 65;
  if (id.startsWith("anthropic/openai/")) return 60;
  if (id.startsWith("anthropic/mistral/")) return 55;
  if (id.startsWith("anthropic/deepinfra/")) return 50;
  if (id.startsWith("anthropic/open_router/")) return 45;
  return 10;
}

export async function discoverFccModels(
  override?: FccOverride,
  query?: string
): Promise<{
  configured: boolean;
  reachable: boolean;
  baseUrl: string;
  totalRemoteModels: number;
  error?: string;
  models: AvailableModelOption[];
}> {
  const cfg = getFccConfig(override);
  const discoveredIds = new Set<string>(STANDARD_FCC_MODELS);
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
      const top = allIds.filter((id) => !id.includes("/"));
      const curatedBackends = allIds
        .filter((id) => scoreCuratedFccModel(id) >= 45 && id.includes("/"))
        .slice(0, 45);
      selected = Array.from(new Set([...top, ...curatedBackends]));
    }

    return selected.map((modelId) => ({
      id: `fcc:${modelId}`,
      label: `FCC · ${modelId.replace(/^anthropic\//, "")}`,
      provider: "fcc",
      modelId,
    }));
  };

  if (!cfg.enabled) {
    const fallbackList = Array.from(discoveredIds);
    return {
      configured: false,
      reachable: false,
      baseUrl: "",
      totalRemoteModels: 0,
      error: cfg.error,
      models: buildCuratedModels(fallbackList),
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
        "x-api-key": cfg.authToken,
        Authorization: `Bearer ${cfg.authToken}`,
        "ngrok-skip-browser-warning": "1",
      },
      signal: controller.signal,
      cache: "no-store",
    });

    if (res.ok) {
      reachable = true;
      try {
        const payload = (await res.json()) as {
          data?: Array<{ id?: string; display_name?: string }>;
          models?: Array<string | { id?: string }>;
        };

        if (Array.isArray(payload.data)) {
          remoteCount = payload.data.length;
          for (const item of payload.data) {
            if (typeof item?.id === "string" && item.id.trim()) {
              discoveredIds.add(item.id.trim());
            }
          }
        }
        if (Array.isArray(payload.models)) {
          remoteCount = Math.max(remoteCount, payload.models.length);
          for (const item of payload.models) {
            const id = typeof item === "string" ? item : item?.id;
            if (typeof id === "string" && id.trim()) {
              discoveredIds.add(id.trim());
            }
          }
        }
      } catch {
        // Endpoint reachable even if payload wasn't standard JSON list
      }
    } else {
      reachError = `FCC responded with HTTP ${res.status}.`;
    }
  } catch (err) {
    reachable = false;
    reachError =
      err instanceof Error && err.name === "AbortError"
        ? "Timed out connecting to FCC proxy."
        : "FCC proxy is offline or unreachable.";
  } finally {
    clearTimeout(timer);
  }

  return {
    configured: true,
    reachable,
    baseUrl: cfg.baseUrl,
    totalRemoteModels: remoteCount,
    error: reachable ? undefined : reachError,
    models: buildCuratedModels(Array.from(discoveredIds)),
  };
}
