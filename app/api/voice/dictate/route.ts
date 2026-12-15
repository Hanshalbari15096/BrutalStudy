import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { generateText } from "ai";
import { NextResponse } from "next/server";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";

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
            "Gemini API key is missing. Add your Gemini key in Keys & Proxy for audio dictation.",
        },
        { status: 500 }
      )
    );
  }

  const audioFile = formData.get("audio");
  const preferredLanguage = String(
    formData.get("preferredLanguage") || "Auto"
  ).trim();

  if (!(audioFile instanceof File) || audioFile.size === 0) {
    return session.attachCookie(
      NextResponse.json(
        { error: "Audio recording is required for dictation." },
        { status: 400 }
      )
    );
  }

  try {
    const googleClient = createGoogleGenerativeAI({ apiKey: googleKey });
    const bytes = new Uint8Array(await audioFile.arrayBuffer());
    const result = await generateText({
      model: googleClient("gemini-2.5-flash"),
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
              text: `Transcribe the student's spoken audio verbatim into clean plain text ready to paste into a study chat input. Language hint: ${preferredLanguage}. Preserve English, Hindi, Hinglish, or Marathi naturally. Output ONLY the transcribed words—no quotes, no labels, no explanation.`,
            },
          ],
        },
      ],
    });

    return session.attachCookie(
      NextResponse.json({
        text: result.text.trim(),
      })
    );
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Audio transcription failed.";
    return session.attachCookie(
      NextResponse.json({ error: msg }, { status: 502 })
    );
  }
}
