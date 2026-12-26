import { NextResponse } from "next/server";
import { discoverFccModels, type AvailableModelOption } from "@/lib/ai/fcc";
import { discoverOmniRouteModels } from "@/lib/ai/omniroute";
import { discoverOpenCodeModels } from "@/lib/ai/opencode";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const fccUrlParam =
    url.searchParams.get("fccUrl") ?? req.headers.get("x-fcc-base-url");
  const fccTokenParam = req.headers.get("x-fcc-auth-token");
  const omniUrlParam =
    url.searchParams.get("omniUrl") ?? req.headers.get("x-omni-base-url");
  const omniKeyParam = req.headers.get("x-omni-api-key");
  const searchQuery = url.searchParams.get("q") ?? undefined;

  const hasGoogle = Boolean(
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
      process.env.GEMINI_API_KEY?.trim()
  );
  const hasOpenai = Boolean(process.env.OPENAI_API_KEY);
  const hasGroq = Boolean(process.env.GROQ_API_KEY);
  const hasDirectProviders = hasGoogle || hasOpenai || hasGroq;

  const [omni, fcc, opencode] = await Promise.all([
    discoverOmniRouteModels(
      {
        baseUrl: omniUrlParam,
        apiKey: omniKeyParam,
      },
      searchQuery
    ),
    discoverFccModels(
      {
        baseUrl: fccUrlParam,
        authToken: fccTokenParam,
      },
      searchQuery
    ),
    discoverOpenCodeModels({ query: searchQuery, fastOnly: true }),
  ]);

  const autoLabel = hasGoogle
    ? "AUTO · Gemini 2.5 Flash (+ Fallback)"
    : omni.configured
      ? omni.reachable
        ? "AUTO · OmniRoute Primary (+ Fallback)"
        : "AUTO · OmniRoute (Standby → Fallback)"
      : fcc.reachable
        ? "AUTO · FCC Proxy (Live)"
        : "AUTO · Gateway (Standby)";

  const models: AvailableModelOption[] = [
    ...omni.models,
    {
      id: "auto",
      label: autoLabel,
      provider: "auto",
      modelId: hasGoogle
        ? "gemini-2.5-flash"
        : omni.configured
          ? "auto"
          : "claude-sonnet-5-5",
    },
  ];

  if (hasGoogle) {
    models.push(
      {
        id: "google:gemini-2.5-flash",
        label: "Google · gemini-2.5-flash",
        provider: "google",
        modelId: "gemini-2.5-flash",
      },
      {
        id: "google:gemini-2.5-flash-lite",
        label: "Google · gemini-2.5-flash-lite",
        provider: "google",
        modelId: "gemini-2.5-flash-lite",
      }
    );
  }

  if (hasOpenai) {
    models.push({
      id: "openai:gpt-4o-mini",
      label: "OpenAI · gpt-4o-mini",
      provider: "openai",
      modelId: "gpt-4o-mini",
    });
  }

  if (hasGroq) {
    models.push({
      id: "groq:llama-3.3-70b-versatile",
      label: "Groq · llama-3.3-70b-versatile",
      provider: "groq",
      modelId: "llama-3.3-70b-versatile",
    });
  }

  models.push(...fcc.models);
  if (opencode.models.length > 0) {
    models.push(...opencode.models.slice(0, 20));
  }

  return NextResponse.json({
    omniReachable: omni.reachable,
    omniConfigured: omni.configured,
    omniHasKey: omni.hasKey,
    omniBaseUrl: omni.baseUrl,
    omniTotalModels: omni.totalRemoteModels,
    omniError: omni.error ?? null,
    fccReachable: fcc.reachable,
    fccConfigured: fcc.configured,
    fccBaseUrl: fcc.baseUrl,
    opencodeInstalled: opencode.installed,
    opencodeVersion: opencode.version,
    opencodeServiceUrl: opencode.serviceUrl,
    opencodeTotalModels: opencode.totalModels,
    totalRemoteModels:
      omni.totalRemoteModels + fcc.totalRemoteModels + opencode.totalModels,
    fccError: fcc.error ?? null,
    hasDirectProviders,
    models,
  });
}
