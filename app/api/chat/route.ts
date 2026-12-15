import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  type ModelMessage,
  type UIMessage,
} from "ai";
import { after } from "next/server";
import {
  buildSystemPrompt,
  isValidStudyRole,
  type StudyRoleId,
} from "@/lib/ai/prompts";
import { getFccConfig, type FccOverride } from "@/lib/ai/fcc";
import { getOmniRouteConfig, type OmniRouteOverride } from "@/lib/ai/omniroute";
import {
  buildProviderChain,
  streamWithFallback,
  type ByokApiKeys,
} from "@/lib/ai/router";
import { createStudyTools } from "@/lib/ai/tools";
import { getOrCreateGuestSession, GUEST_COOKIE_NAME } from "@/lib/auth/guestSession";
import { getOrCreateChat, isUuid } from "@/lib/db/repository";
import { assembleContextForTurn } from "@/lib/memory/contextAssembler";
import { runPostTurnMemoryPipeline } from "@/lib/memory/extractor";
import {
  checkRateLimit,
  extractClientIdentifier,
  rateLimitExceededResponse,
  rateLimitHeaders,
} from "@/lib/rateLimit";

export const maxDuration = 30;

type ChatRequestBody = {
  id?: string;
  chatId?: string;
  messages?: UIMessage[];
  prompt?: string;
  role?: string;
  preferredLanguage?: string;
  model?: string;
  fccBaseUrl?: string;
  fccAuthToken?: string;
  omniBaseUrl?: string;
  omniApiKey?: string;
  apiKeys?: {
    google?: string;
    openai?: string;
    groq?: string;
  };
  simulatePrimaryFailure?: boolean;
};

function extractLatestUserText(messages: UIMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role === "user") {
      return msg.parts
        .filter((p): p is { type: "text"; text: string } => p.type === "text")
        .map((p) => p.text)
        .join("\n")
        .trim();
    }
  }
  return "";
}

export async function POST(req: Request) {
  const session = await getOrCreateGuestSession();

  const rl = await checkRateLimit(
    "chat",
    extractClientIdentifier(req, session.userId)
  );
  if (!rl.allowed) {
    return session.attachCookie(rateLimitExceededResponse(rl));
  }

  let body: ChatRequestBody;
  try {
    body = (await req.json()) as ChatRequestBody;
  } catch {
    return Response.json(
      { error: "Invalid JSON request body." },
      { status: 400, headers: rateLimitHeaders(rl) }
    );
  }

  const fccOverride: FccOverride = {
    baseUrl:
      typeof body.fccBaseUrl === "string" && body.fccBaseUrl.trim()
        ? body.fccBaseUrl.trim()
        : req.headers.get("x-fcc-base-url"),
    authToken:
      typeof body.fccAuthToken === "string" && body.fccAuthToken.trim()
        ? body.fccAuthToken.trim()
        : req.headers.get("x-fcc-auth-token"),
  };

  const omniOverride: OmniRouteOverride = {
    baseUrl:
      typeof body.omniBaseUrl === "string" && body.omniBaseUrl.trim()
        ? body.omniBaseUrl.trim()
        : req.headers.get("x-omni-base-url"),
    apiKey:
      typeof body.omniApiKey === "string" && body.omniApiKey.trim()
        ? body.omniApiKey.trim()
        : req.headers.get("x-omni-api-key"),
  };

  const fccCfg = getFccConfig(fccOverride);
  if (fccOverride.baseUrl && fccCfg.error) {
    return Response.json(
      { error: fccCfg.error },
      { status: 400, headers: rateLimitHeaders(rl) }
    );
  }

  const omniCfg = getOmniRouteConfig(omniOverride);
  if (omniOverride.baseUrl && omniCfg.error) {
    return Response.json(
      { error: omniCfg.error },
      { status: 400, headers: rateLimitHeaders(rl) }
    );
  }

  const apiKeys: ByokApiKeys = {
    google:
      typeof body.apiKeys?.google === "string" && body.apiKeys.google.trim()
        ? body.apiKeys.google.trim()
        : req.headers.get("x-google-api-key"),
    openai:
      typeof body.apiKeys?.openai === "string" && body.apiKeys.openai.trim()
        ? body.apiKeys.openai.trim()
        : req.headers.get("x-openai-api-key"),
    groq:
      typeof body.apiKeys?.groq === "string" && body.apiKeys.groq.trim()
        ? body.apiKeys.groq.trim()
        : req.headers.get("x-groq-api-key"),
  };

  const preferredModel =
    typeof body.model === "string" && body.model.trim()
      ? body.model.trim()
      : omniCfg.enabled
        ? `omniroute:${omniCfg.defaultModel}`
        : "auto";

  if (
    buildProviderChain(preferredModel, fccOverride, omniOverride, apiKeys)
      .length === 0
  ) {
    return Response.json(
      {
        error:
          "No AI provider connected. Click 'Keys & Proxy' to add a Gemini/OpenAI/Groq API key or connect your FCC / OmniRoute proxy.",
      },
      { status: 503, headers: rateLimitHeaders(rl) }
    );
  }

  const role: StudyRoleId = isValidStudyRole(body.role)
    ? body.role
    : "doubt_solver";

  const requestedChatId = body.chatId ?? body.id;
  const chatId = isUuid(requestedChatId) ? requestedChatId : crypto.randomUUID();

  let modelMessages: ModelMessage[];
  let latestUserText = "";

  if (Array.isArray(body.messages) && body.messages.length > 0) {
    modelMessages = await convertToModelMessages(body.messages);
    latestUserText = extractLatestUserText(body.messages);
  } else if (typeof body.prompt === "string" && body.prompt.trim().length > 0) {
    latestUserText = body.prompt.trim();
    modelMessages = [{ role: "user", content: latestUserText }];
  } else {
    return Response.json(
      { error: "Provide a non-empty messages array or prompt string." },
      { status: 400, headers: rateLimitHeaders(rl) }
    );
  }

  // Ensure chat row exists and assemble 3-tier memory context in parallel
  const [, assembled] = await Promise.all([
    getOrCreateChat(session.userId, chatId, role).catch(() => null),
    assembleContextForTurn(session.userId, chatId, latestUserText),
  ]);

  const system = buildSystemPrompt(role, {
    preferredLanguage:
      typeof body.preferredLanguage === "string" && body.preferredLanguage.trim()
        ? body.preferredLanguage.trim()
        : "Auto (match student's language)",
    chatMemorySummary: assembled.chatMemorySummary,
    chatMemoryFacts: assembled.chatMemoryFacts,
    globalStudentFacts: assembled.globalStudentFacts,
  });

  const startedAt = performance.now();
  let resolveStreamFinish!: (assistantText: string) => void;
  const streamFinishPromise = new Promise<string>((resolve) => {
    resolveStreamFinish = resolve;
  });

  const tools = createStudyTools({
    userId: session.userId,
    chatId,
    latestUserText,
  });

  const simulatePrimaryFailure =
    process.env.SIMULATE_PRIMARY_FAILURE === "true" ||
    req.headers.get("x-simulate-primary-failure") === "1" ||
    Boolean(body.simulatePrimaryFailure);

  const routed = await streamWithFallback({
    system,
    messages: modelMessages,
    tools,
    maxSteps: 5,
    preferredModel,
    fccOverride,
    omniOverride,
    apiKeys,
    simulatePrimaryFailure,
    onComplete: (text) => resolveStreamFinish(text),
  });

  if (!routed.ok) {
    resolveStreamFinish("");
    return Response.json(
      {
        error: routed.error,
        providersTried: routed.providersTried,
      },
      { status: 503, headers: rateLimitHeaders(rl) }
    );
  }

  // Non-blocking post-turn persistence, extraction, and Redis cache refresh
  after(async () => {
    const assistantText = await streamFinishPromise;
    if (!assistantText.trim()) return;
    const totalLatencyMs = Math.round(performance.now() - startedAt);
    await runPostTurnMemoryPipeline({
      userId: session.userId,
      chatId,
      roleUsed: role,
      userText: latestUserText,
      assistantText,
      latencyMs: totalLatencyMs,
    });
  });

  const headers: Record<string, string> = {
    ...rateLimitHeaders(rl),
    "X-Study-Role": role,
    "X-Chat-Id": chatId,
    "X-Memory-Cache": assembled.cacheHit ? "HIT" : "MISS",
    "X-Memory-Latency-Ms": String(assembled.assemblyLatencyMs),
    "X-Provider-Used": routed.providerUsed,
    "X-Model-Used": routed.modelId,
    "X-Fallback-Used": routed.fallbackUsed ? "true" : "false",
    "X-TTFT-Ms": String(routed.serverTtftMs),
  };

  if (session.isNew) {
    headers["Set-Cookie"] = `${GUEST_COOKIE_NAME}=${session.userId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`;
  }

  return createUIMessageStreamResponse({
    stream: routed.stream,
    headers,
  });
}
