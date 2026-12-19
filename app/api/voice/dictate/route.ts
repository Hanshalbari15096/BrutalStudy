import { google } from "@ai-sdk/google";
import { generateText, type LanguageModel } from "ai";
import { NextResponse } from "next/server";
import {
  createOmniRouteLanguageModel,
  isOmniRoutePresent,
} from "@/lib/ai/omniroute";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";

export const maxDuration = 30;

export async function POST(req: Request) {
  const session = await getOrCreateGuestSession();

  const formData = await req.formData();
  const audioFile = formData.get("audio");
  const preferredLanguage = String(
    formData.get("preferredLanguage") || "Auto"
  ).trim();
  const rawOmniBaseUrl = formData.get("omniBaseUrl");
  const rawOmniApiKey = formData.get("omniApiKey");

  if (!(audioFile instanceof File) || audioFile.size === 0) {
    return session.attachCookie(
      NextResponse.json(
        { error: "Audio recording is required for dictation." },
        { status: 400 }
      )
    );
  }

  const omniOverride = {
    baseUrl: typeof rawOmniBaseUrl === "string" ? rawOmniBaseUrl : undefined,
    apiKey: typeof rawOmniApiKey === "string" ? rawOmniApiKey : undefined,
  };

  const omniCheck = await isOmniRoutePresent(omniOverride);

  // Strict routing rule: rely on Gemini API key IF AND ONLY IF no OmniRoute is present.
  let model: LanguageModel;
  let providerUsed: "omniroute" | "gemini";

  if (omniCheck.present) {
    const omniModel = createOmniRouteLanguageModel("auto/best-vision", omniOverride);
    if (!omniModel) {
      return session.attachCookie(
        NextResponse.json(
          { error: "OmniRoute is detected but failed to initialize dictation model." },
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
              "No OmniRoute server is present and GOOGLE_GENERATIVE_AI_API_KEY is missing.",
          },
          { status: 500 }
        )
      );
    }
    model = google("gemini-2.5-flash");
    providerUsed = "gemini";
  }

  try {
    const bytes = new Uint8Array(await audioFile.arrayBuffer());
    const result = await generateText({
      model,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "file",
              data: bytes,
              mediaType: audioFile.type || "audio/webm",
            },
            {
              type: "text",
              text: `Transcribe the student's spoken audio verbatim into clean plain text ready to paste into a study chat input. Language hint: ${preferredLanguage}. Stick to English, Hindi, or Hinglish naturally. Output ONLY the transcribed words—no quotes, no labels, no explanation.`,
            },
          ],
        },
      ],
    });

    return session.attachCookie(
      NextResponse.json({
        text: result.text.trim(),
        providerUsed,
      })
    );
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Audio transcription failed.";
    return session.attachCookie(
      NextResponse.json({ error: msg, providerUsed }, { status: 502 })
    );
  }
}
