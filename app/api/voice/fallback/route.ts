import { google } from "@ai-sdk/google";
import { generateText, stepCountIs, type LanguageModel } from "ai";
import { NextResponse } from "next/server";
import {
  createOmniRouteLanguageModel,
  isOmniRoutePresent,
} from "@/lib/ai/omniroute";
import { buildSystemPrompt } from "@/lib/ai/prompts";
import { createStudyTools } from "@/lib/ai/tools";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";
import { isUuid } from "@/lib/db/repository";
import { assembleContextForTurn } from "@/lib/memory/contextAssembler";

export const maxDuration = 120;

export async function POST(req: Request) {
  const session = await getOrCreateGuestSession();

  const formData = await req.formData();
  const audioFile = formData.get("audio");
  const rawText = formData.get("text");
  const rawChatId = formData.get("chatId");
  const rawLang = formData.get("preferredLanguage");
  const rawOmniBaseUrl = formData.get("omniBaseUrl");
  const rawOmniApiKey = formData.get("omniApiKey");

  const omniOverride = {
    baseUrl: typeof rawOmniBaseUrl === "string" ? rawOmniBaseUrl : undefined,
    apiKey: typeof rawOmniApiKey === "string" ? rawOmniApiKey : undefined,
  };

  const hasAudio = audioFile instanceof File && audioFile.size > 0;
  const omniCheck = await isOmniRoutePresent(omniOverride);

  // Strict routing rule: rely on Gemini API key IF AND ONLY IF no OmniRoute is present.
  let model: LanguageModel;
  let providerUsed: "omniroute" | "gemini";

  if (omniCheck.present) {
    const modelId = hasAudio ? "auto/best-vision" : omniCheck.cfg.defaultModel || "auto";
    const omniModel = createOmniRouteLanguageModel(modelId, omniOverride);
    if (!omniModel) {
      return session.attachCookie(
        NextResponse.json(
          { error: "OmniRoute is detected but failed to initialize model." },
          { status: 502 }
        )
      );
    }
    model = omniModel;
    providerUsed = "omniroute";
  } else {
    const hasGeminiKey = Boolean(
      process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
        process.env.GEMINI_API_KEY?.trim()
    );
    if (!hasGeminiKey) {
      return session.attachCookie(
        NextResponse.json(
          {
            error:
              "No OmniRoute server is present and GOOGLE_GENERATIVE_AI_API_KEY is missing. Start OmniRoute or add your Gemini key to .env.local.",
          },
          { status: 500 }
        )
      );
    }
    model = google("gemini-2.5-flash");
    providerUsed = "gemini";
  }

  const chatId =
    typeof rawChatId === "string" && isUuid(rawChatId)
      ? rawChatId
      : crypto.randomUUID();
  const preferredLanguage =
    typeof rawLang === "string" && rawLang.trim()
      ? rawLang.trim()
      : "Auto (stick to English, Hindi, or Hinglish)";

  const assembled = await assembleContextForTurn(session.userId, chatId, "");
  const system = buildSystemPrompt("voice_duplex", {
    preferredLanguage,
    chatMemorySummary: assembled.chatMemorySummary,
    chatMemoryFacts: assembled.chatMemoryFacts,
    globalStudentFacts: assembled.globalStudentFacts,
  });

  const allTools = createStudyTools({ userId: session.userId, chatId });
  const tools = {
    control_pomodoro_timer: allTools.control_pomodoro_timer,
    save_memory_fact: allTools.save_memory_fact,
  };

  let userParts: Array<
    | { type: "text"; text: string }
    | { type: "file"; data: Uint8Array; mediaType: string }
  > = [];

  if (hasAudio && audioFile instanceof File) {
    const bytes = new Uint8Array(await audioFile.arrayBuffer());
    userParts = [
      {
        type: "file",
        data: bytes,
        mediaType: audioFile.type || "audio/webm",
      },
      {
        type: "text",
        text: "Listen to this student voice message and respond directly in pure speakable prose (1-3 short sentences) in English, Hindi, or Hinglish only. Call tools if requested.",
      },
    ];
  } else if (typeof rawText === "string" && rawText.trim()) {
    userParts = [{ type: "text", text: rawText.trim() }];
  } else {
    return session.attachCookie(
      NextResponse.json(
        { error: "Provide an audio recording or text message." },
        { status: 400 }
      )
    );
  }

  try {
    const result = await generateText({
      model,
      system,
      messages: [{ role: "user", content: userParts }],
      tools,
      stopWhen: stepCountIs(3),
    });

    const toolResults = result.steps.flatMap((step) =>
      step.toolResults.map((tr) => ({
        toolName: tr.toolName,
        output: tr.output,
      }))
    );

    return session.attachCookie(
      NextResponse.json({
        replyText: result.text.trim(),
        toolResults,
        providerUsed,
      })
    );
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : `Voice request failed via ${providerUsed}.`;
    return session.attachCookie(
      NextResponse.json({ error: msg, providerUsed }, { status: 502 })
    );
  }
}
