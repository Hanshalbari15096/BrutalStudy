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
  type StreamCompletionResult,
} from "@/lib/ai/router";
import { createStudyTools } from "@/lib/ai/tools";
import { getOrCreateGuestSession, GUEST_COOKIE_NAME } from "@/lib/auth/guestSession";
import { getOrCreateChat, isUuid } from "@/lib/db/repository";
import { assembleContextForTurn } from "@/lib/memory/contextAssembler";
import { runPostTurnMemoryPipeline } from "@/lib/memory/extractor";
import { checkLiveHealthAndAutoRollback } from "@/lib/optimizer/health";
import { computeCallCostUsd } from "@/lib/optimizer/pricing";
import { getActiveOptimizerOverlay } from "@/lib/optimizer/store";
import { appendTrace, extractSignalsFromResponse, type OptimizerTrace } from "@/lib/optimizer/traces";
import {
  checkRateLimit,
  extractClientIdentifier,
  rateLimitExceededResponse,
  rateLimitHeaders,
} from "@/lib/rateLimit";

export const maxDuration = 120;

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

  const hasGeminiKey = Boolean(
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
      process.env.GEMINI_API_KEY?.trim()
  );

  const preferredModel =
    typeof body.model === "string" && body.model.trim()
      ? body.model.trim()
      : hasGeminiKey
        ? "google:gemini-2.5-flash"
        : omniCfg.enabled
          ? `omniroute:${omniCfg.defaultModel}`
          : "auto";

  if (buildProviderChain(preferredModel, fccOverride, omniOverride).length === 0) {
    return Response.json(
      {
        error:
          "No AI provider connected. Start OmniRoute (port 20128) or FCC (port 8082), or configure cloud API keys.",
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

  const optimizerInfo = await getActiveOptimizerOverlay(role);

  const system = buildSystemPrompt(role, {
    preferredLanguage:
      typeof body.preferredLanguage === "string" && body.preferredLanguage.trim()
        ? body.preferredLanguage.trim()
        : "Auto (stick to English, Hindi, or Hinglish)",
    chatMemorySummary: assembled.chatMemorySummary,
    chatMemoryFacts: assembled.chatMemoryFacts,
    globalStudentFacts: assembled.globalStudentFacts,
    optimizerOverlay: optimizerInfo.overlayPrompt,
  });

  const startedAt = performance.now();
  let resolveStreamFinish!: (result: StreamCompletionResult) => void;
  const streamFinishPromise = new Promise<StreamCompletionResult>((resolve) => {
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
    simulatePrimaryFailure,
    onComplete: (result) => resolveStreamFinish(result),
  });

  if (!routed.ok) {
    resolveStreamFinish({
      text: "",
      usage: { promptTokens: 0, completionTokens: 0, estimated: true },
      toolCalls: [],
    });

    // Record the provider failure as an honest error trace (after response,
    // non-blocking) so the online health guard can observe degradation and
    // auto-rollback if needed — otherwise error-rate triggers were unreachable.
    const failedAtMs = Math.round(performance.now() - startedAt);
    after(async () => {
      try {
        await appendTrace({
          runId: `live-${crypto.randomUUID().slice(0, 8)}`,
          taskId: chatId,
          split: "live",
          source: "live_chat",
          category: role,
          configHash: optimizerInfo.configHash,
          versionId: optimizerInfo.versionId,
          model: routed.providersTried[routed.providersTried.length - 1] ?? "none",
          executionMode: "live",
          toolCalls: [],
          signalsPresent: [],
          responsePreview: `[ERROR] ${routed.error}`.slice(0, 220),
          outcome: "error",
          passedChecks: 0,
          totalChecks: 1,
          failedChecks: ["provider_unreachable"],
          promptTokens: 0,
          completionTokens: 0,
          costUsd: 0,
          tokensEstimated: true,
          latencyMs: failedAtMs,
          terminationReason: "provider_unreachable",
          providerError: routed.error,
          createdAt: new Date().toISOString(),
        });
        await checkLiveHealthAndAutoRollback();
      } catch {
        // never break the 503 path on trace/health failure
      }
    });

    return Response.json(
      {
        error: routed.error,
        providersTried: routed.providersTried,
      },
      { status: 503, headers: rateLimitHeaders(rl) }
    );
  }

  // Non-blocking post-turn persistence, extraction, Redis cache refresh & optimizer trace logging
  after(async () => {
    const completion = await streamFinishPromise;
    const assistantText = completion.text;

    if (!assistantText.trim()) {
      // Stream finished (or aborted/errored) with no usable text — record an
      // honest failed trace so the online health guard sees this turn; then
      // skip memory extraction (nothing to extract).
      try {
        const totalLatencyMs = Math.round(performance.now() - startedAt);
        await appendTrace({
          runId: `live-${crypto.randomUUID().slice(0, 8)}`,
          taskId: chatId,
          split: "live",
          source: "live_chat",
          category: role,
          configHash: optimizerInfo.configHash,
          versionId: optimizerInfo.versionId,
          model: routed.modelId,
          executionMode: "live",
          toolCalls: [],
          signalsPresent: [],
          responsePreview: "[ERROR] empty response",
          outcome: "error",
          passedChecks: 0,
          totalChecks: 1,
          failedChecks: ["empty_response"],
          promptTokens: 0,
          completionTokens: 0,
          costUsd: 0,
          tokensEstimated: true,
          latencyMs: totalLatencyMs,
          terminationReason: "empty_response",
          providerError: "Stream finished without any assistant text.",
          createdAt: new Date().toISOString(),
        });
        await checkLiveHealthAndAutoRollback();
      } catch {
        // never break live chat on trace/health failure
      }
      return;
    }

    const totalLatencyMs = Math.round(performance.now() - startedAt);
    const signalsPresent = extractSignalsFromResponse(assistantText);

    // Real token accounting: prefer provider-reported usage from the stream,
    // estimate (clearly flagged) only when the provider never reported tokens.
    const estimatedTokens = completion.usage.estimated;
    const promptTokens = estimatedTokens
      ? Math.ceil((system.length + latestUserText.length) / 4)
      : completion.usage.promptTokens;
    const completionTokens = estimatedTokens
      ? Math.ceil(assistantText.length / 4)
      : completion.usage.completionTokens;
    const cost = computeCallCostUsd({
      modelId: routed.modelId,
      promptTokens,
      completionTokens,
      tokensEstimated: estimatedTokens,
    });

    const trace: OptimizerTrace = {
      runId: `live-${crypto.randomUUID().slice(0, 8)}`,
      taskId: chatId,
      split: "live",
      source: "live_chat",
      category: role,
      configHash: optimizerInfo.configHash,
      versionId: optimizerInfo.versionId,
      model: routed.modelId,
      executionMode: "live",
      toolCalls: completion.toolCalls.map((c, idx) => ({
        name: c.name,
        attempt: idx,
        succeeded: c.succeeded,
      })),
      signalsPresent,
      responsePreview: assistantText.slice(0, 220),
      outcome: signalsPresent.length > 0 || completion.toolCalls.length > 0 ? "success" : "failed",
      passedChecks: signalsPresent.length + completion.toolCalls.length,
      totalChecks: Math.max(signalsPresent.length + completion.toolCalls.length, 1),
      failedChecks:
        signalsPresent.length === 0 && completion.toolCalls.length === 0
          ? ["no_pedagogical_signals"]
          : [],
      promptTokens: cost.promptTokens,
      completionTokens: cost.completionTokens,
      costUsd: cost.costUsd,
      tokensEstimated: estimatedTokens,
      latencyMs: totalLatencyMs,
      terminationReason: "completed",
      createdAt: new Date().toISOString(),
    };

    try {
      await appendTrace(trace);
      // Closed loop: check the promoted version's live health and auto-revert
      // to the parent version if recent turns degrade.
      await checkLiveHealthAndAutoRollback();
    } catch {
      // never break live chat on trace write / health-check failure
    }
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
    "X-Agent-Version": optimizerInfo.versionId,
    "X-Agent-Config-Hash": optimizerInfo.configHash,
  };

  if (session.isNew) {
    headers["Set-Cookie"] = `${GUEST_COOKIE_NAME}=${session.userId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`;
  }

  return createUIMessageStreamResponse({
    stream: routed.stream,
    headers,
  });
}
