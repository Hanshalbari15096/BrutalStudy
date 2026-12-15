import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { generateText, stepCountIs } from "ai";
import { NextResponse } from "next/server";
import { buildSystemPrompt } from "@/lib/ai/prompts";
import { createStudyTools } from "@/lib/ai/tools";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";
import { isUuid } from "@/lib/db/repository";
import { assembleContextForTurn } from "@/lib/memory/contextAssembler";

export const maxDuration = 30;

export async function POST(req: Request) {
  const session = await getOrCreateGuestSession();

  const formData = await req.formData();
  const rawGoogleKey = formData.get("googleApiKey");
  const googleKey =
    (typeof rawGoogleKey === "string" ? rawGoogleKey.trim() : "") ||
    req.headers.get("x-google-api-key")?.trim() ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    "";

  if (!googleKey) {
    return session.attachCookie(
      NextResponse.json(
        {
          error:
            "Gemini API key is missing. Add your Gemini key in Keys & Proxy to use Push-to-Talk fallback.",
        },
        { status: 500 }
      )
    );
  }

  const audioFile = formData.get("audio");
  const rawText = formData.get("text");
  const rawChatId = formData.get("chatId");
  const rawLang = formData.get("preferredLanguage");

  const chatId =
    typeof rawChatId === "string" && isUuid(rawChatId)
      ? rawChatId
      : crypto.randomUUID();
  const preferredLanguage =
    typeof rawLang === "string" && rawLang.trim()
      ? rawLang.trim()
      : "Auto (match student's language)";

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

  if (audioFile instanceof File && audioFile.size > 0) {
    const bytes = new Uint8Array(await audioFile.arrayBuffer());
    userParts = [
      {
        type: "file",
        data: bytes,
        mediaType: audioFile.type || "audio/webm",
      },
      {
        type: "text",
        text: "Listen to this student voice message and respond directly in pure speakable prose (1-3 short sentences). Call tools if requested.",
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

  const googleClient = createGoogleGenerativeAI({ apiKey: googleKey });
  const result = await generateText({
    model: googleClient("gemini-2.5-flash"),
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
    })
  );
}
