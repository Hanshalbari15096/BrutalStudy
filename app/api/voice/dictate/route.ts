import { google } from "@ai-sdk/google";
import { generateText } from "ai";
import { NextResponse } from "next/server";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";

export const maxDuration = 30;

export async function POST(req: Request) {
  const session = await getOrCreateGuestSession();

  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    return session.attachCookie(
      NextResponse.json(
        {
          error:
            "GOOGLE_GENERATIVE_AI_API_KEY is missing. Add it to .env.local for audio dictation fallback.",
        },
        { status: 500 }
      )
    );
  }

  const formData = await req.formData();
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
    const bytes = new Uint8Array(await audioFile.arrayBuffer());
    const result = await generateText({
      model: google("gemini-2.5-flash"),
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
