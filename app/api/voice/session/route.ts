import { Behavior, GoogleGenAI, Modality, Type } from "@google/genai";
import { NextResponse } from "next/server";
import { isOmniRoutePresent } from "@/lib/ai/omniroute";
import { buildSystemPrompt } from "@/lib/ai/prompts";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";
import { getHotChatCache } from "@/lib/db/redis";
import { isUuid, listMemoryFacts } from "@/lib/db/repository";
import {
  checkRateLimit,
  extractClientIdentifier,
  rateLimitExceededResponse,
  rateLimitHeaders,
} from "@/lib/rateLimit";

export const runtime = "edge";

export async function POST(req: Request) {
  const session = await getOrCreateGuestSession();

  const rl = await checkRateLimit(
    "voice",
    extractClientIdentifier(req, session.userId)
  );
  if (!rl.allowed) {
    return session.attachCookie(rateLimitExceededResponse(rl));
  }

  let body: {
    chatId?: string | null;
    preferredLanguage?: string;
    omniBaseUrl?: string | null;
    omniApiKey?: string | null;
    forceGeminiLive?: boolean;
  } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    // allow empty JSON body
  }

  // Prefer direct Gemini 3.8 Live WebSocket when explicitly requested (e.g. Live tab in Voice Chamber)
  if (!body.forceGeminiLive) {
    const omniCheck = await isOmniRoutePresent({
      baseUrl: body.omniBaseUrl,
      apiKey: body.omniApiKey,
    });
    if (omniCheck.present) {
      return session.attachCookie(
        NextResponse.json(
          {
            useOmniRoute: true,
            providerUsed: "omniroute",
            message:
              "OmniRoute is active — Voice Tutor is using OmniRoute instead of your Gemini key.",
          },
          { status: 200, headers: rateLimitHeaders(rl) }
        )
      );
    }
  }

  const apiKey =
    process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return session.attachCookie(
      NextResponse.json(
        {
          error:
            "No OmniRoute server is present and GOOGLE_GENERATIVE_AI_API_KEY is missing. Start OmniRoute or add your Gemini key to .env.local.",
        },
        { status: 500, headers: rateLimitHeaders(rl) }
      )
    );
  }

  const chatId = isUuid(body.chatId) ? body.chatId : null;
  const preferredLanguage =
    typeof body.preferredLanguage === "string" && body.preferredLanguage.trim()
      ? body.preferredLanguage.trim()
      : "Auto (stick to English, Hindi, or Hinglish)";

  // Fast parallel context read (< 50ms): Redis hot cache + global facts
  const [hotCache, facts] = await Promise.all([
    chatId ? getHotChatCache(chatId) : Promise.resolve(null),
    listMemoryFacts(session.userId, chatId).catch(() => ({
      chatFacts: [],
      globalFacts: [],
    })),
  ]);

  const chatMemorySummary =
    hotCache?.rolling_summary?.trim() || "Live voice study session.";
  const chatFactsList =
    hotCache?.chat_memory_facts?.length
      ? hotCache.chat_memory_facts
      : facts.chatFacts;

  const formatFacts = (items: typeof facts.globalFacts, max: number) =>
    items.length === 0
      ? "None recorded yet."
      : items
          .slice(0, max)
          .map((f) => `- [${f.category.toUpperCase()}] ${f.topic}: ${f.fact_text}`)
          .join("\n");

  const systemPrompt = buildSystemPrompt("voice_duplex", {
    preferredLanguage,
    chatMemorySummary,
    chatMemoryFacts: formatFacts(chatFactsList, 6),
    globalStudentFacts: formatFacts(facts.globalFacts, 5),
  });

  const liveModel = process.env.GEMINI_LIVE_MODEL || "gemini-3.8-live";

  try {
    const ai = new GoogleGenAI({
      apiKey,
      apiVersion: "v1alpha",
    });

    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(Date.now() + 60 * 60_000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 10 * 60_000).toISOString(),
        liveConnectConstraints: {
          model: liveModel,
          config: {
            responseModalities: [Modality.AUDIO],
            systemInstruction: systemPrompt,
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            tools: [
              {
                functionDeclarations: [
                  {
                    name: "control_pomodoro_timer",
                    description:
                      "Start, pause, reset, or switch mode on the student's live Pomodoro timer in the UI.",
                    behavior: Behavior.NON_BLOCKING,
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        action: {
                          type: Type.STRING,
                          enum: ["start", "pause", "reset", "switch_mode"],
                        },
                        mode: {
                          type: Type.STRING,
                          enum: ["focus", "short_break", "long_break"],
                        },
                        duration_minutes: {
                          type: Type.INTEGER,
                        },
                        task_title: {
                          type: Type.STRING,
                        },
                      },
                      required: ["action"],
                    },
                  },
                  {
                    name: "save_memory_fact",
                    description:
                      "Save a weak topic, misconception, mastered topic, or exam date from the voice session.",
                    behavior: Behavior.NON_BLOCKING,
                    parameters: {
                      type: Type.OBJECT,
                      properties: {
                        scope: {
                          type: Type.STRING,
                          enum: ["chat", "global"],
                        },
                        category: {
                          type: Type.STRING,
                          enum: [
                            "weak_topic",
                            "mastered_topic",
                            "misconception",
                            "exam_date",
                            "preference",
                            "goal",
                          ],
                        },
                        topic: { type: Type.STRING },
                        fact_text: { type: Type.STRING },
                      },
                      required: ["scope", "category", "topic", "fact_text"],
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    });

    if (!token.name) {
      throw new Error("Empty ephemeral token returned by Gemini API.");
    }

    return session.attachCookie(
      NextResponse.json(
        {
          token: token.name,
          model: liveModel,
          apiVersion: "v1alpha",
          preferredLanguage,
          providerUsed: "gemini",
          expiresInSeconds: 600,
        },
        { headers: rateLimitHeaders(rl) }
      )
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to mint ephemeral token.";
    return session.attachCookie(
      NextResponse.json({ error: message }, { status: 502 })
    );
  }
}
