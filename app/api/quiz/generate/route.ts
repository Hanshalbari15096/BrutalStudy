import { google } from "@ai-sdk/google";
import { generateText, type LanguageModel } from "ai";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createFccLanguageModel, getFccConfig } from "@/lib/ai/fcc";
import {
  createOmniRouteLanguageModel,
  getOmniRouteConfig,
} from "@/lib/ai/omniroute";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";
import {
  checkRateLimit,
  extractClientIdentifier,
  rateLimitExceededResponse,
  rateLimitHeaders,
} from "@/lib/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_FILES = 8;
const MAX_TOTAL_BYTES = 15 * 1024 * 1024;
const GENERATE_TIMEOUT_MS = 45_000;

const ALLOWED_MEDIA_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
]);

const QuizPayloadSchema = z.object({
  title: z.string().min(1).max(100),
  subject: z.string().default("General"),
  questions: z
    .array(
      z.object({
        question: z.string().min(1),
        options: z.array(z.string().min(1)).length(4),
        correctIndex: z.number().int().min(0).max(3),
        explanation: z.string().min(1),
      })
    )
    .min(1)
    .max(15),
});

function resolveMediaType(file: File): string | null {
  const mime = (file.type || "").toLowerCase().trim();
  if (mime === "image/jpg") return "image/jpeg";
  if (ALLOWED_MEDIA_TYPES.has(mime)) return mime;

  const name = file.name.toLowerCase();
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".heic")) return "image/heic";
  if (name.endsWith(".heif")) return "image/heif";
  if (name.endsWith(".pdf")) return "application/pdf";
  return null;
}

function buildCandidates(hasImages: boolean): Array<{ id: string; model: LanguageModel }> {
  const candidates: Array<{ id: string; model: LanguageModel }> = [];

  const geminiKey =
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    candidates.push({
      id: "google:gemini-2.5-flash",
      model: google("gemini-2.5-flash"),
    });
  }

  const omni = getOmniRouteConfig();
  if (omni.configured) {
    const modelName = hasImages ? "auto/best-vision" : "auto";
    const omniModel = createOmniRouteLanguageModel(modelName);
    if (omniModel) {
      candidates.push({ id: `omniroute:${modelName}`, model: omniModel });
    }
  }

  const fcc = getFccConfig();
  if (fcc.enabled) {
    const fccModel = createFccLanguageModel(fcc.defaultModel);
    if (fccModel) {
      candidates.push({ id: `fcc:${fcc.defaultModel}`, model: fccModel });
    }
  }

  return candidates;
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const first = candidate.indexOf("{");
    const last = candidate.lastIndexOf("}");
    if (first !== -1 && last > first) {
      return JSON.parse(candidate.slice(first, last + 1));
    }
    throw new Error("Model output did not contain valid JSON.");
  }
}

export async function POST(req: NextRequest) {
  const session = await getOrCreateGuestSession();
  const rl = await checkRateLimit(
    "chat",
    extractClientIdentifier(req, session.userId)
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl);
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data." },
      { status: 400 }
    );
  }

  const topic = String(formData.get("topic") ?? "").trim();
  const subject = String(formData.get("subject") ?? "General").trim();
  const noteText = String(formData.get("noteText") ?? "").trim();
  const difficulty = String(formData.get("difficulty") ?? "medium").trim();
  const rawCount = Number(formData.get("questionCount") ?? 5);
  const questionCount = Number.isFinite(rawCount)
    ? Math.max(3, Math.min(12, Math.round(rawCount)))
    : 5;

  const rawEntries = [
    ...formData.getAll("files"),
    ...formData.getAll("file"),
  ].filter((entry): entry is File => entry instanceof File && entry.size > 0);

  if (!topic && !noteText && rawEntries.length === 0) {
    return NextResponse.json(
      { error: "Enter a topic, paste notes, or upload note photos to generate a quiz." },
      { status: 400 }
    );
  }

  if (rawEntries.length > MAX_FILES) {
    return NextResponse.json(
      { error: `Too many files (${rawEntries.length}). Maximum is ${MAX_FILES}.` },
      { status: 400 }
    );
  }

  let totalBytes = 0;
  const fileParts: Array<{ type: "file"; data: Uint8Array; mediaType: string }> = [];
  for (const file of rawEntries) {
    totalBytes += file.size;
    if (totalBytes > MAX_TOTAL_BYTES) {
      return NextResponse.json(
        { error: "Total upload size exceeds 15 MB limit." },
        { status: 400 }
      );
    }
    const mediaType = resolveMediaType(file);
    if (!mediaType) {
      return NextResponse.json(
        { error: `Unsupported file type: "${file.name}".` },
        { status: 400 }
      );
    }
    fileParts.push({
      type: "file",
      data: new Uint8Array(await file.arrayBuffer()),
      mediaType,
    });
  }

  const candidates = buildCandidates(fileParts.length > 0);
  if (candidates.length === 0) {
    const label = topic || (noteText ? noteText.slice(0, 36) : subject || "Study Topic");
    const previewCount = Math.min(Math.max(1, questionCount), 5);
    const bank = [
      {
        question: `[Preview] What is the core idea behind "${label}"?`,
        options: [
          "Understanding the underlying principle and edge cases",
          "Memorizing without checking constraints",
          "Skipping verification steps entirely",
          "Ignoring input/output relationships",
        ],
        correctIndex: 0,
        explanation:
          "Configure GOOGLE_GENERATIVE_AI_API_KEY or OmniRoute in .env.local for live AI-generated questions tailored to your notes.",
      },
      {
        question: "[Preview] Which study strategy maximizes retention for this topic?",
        options: [
          "Passive re-reading once",
          "Active recall with spaced repetition",
          "Copying definitions verbatim",
          "Skipping practice problems",
        ],
        correctIndex: 1,
        explanation: "Active recall forces memory retrieval and strengthens retention.",
      },
      {
        question: "[Preview] Why should you verify boundary/edge cases before submitting?",
        options: [
          "They never affect exam scores",
          "Most hidden failures cluster on empty, zero, or extreme inputs",
          "They only apply to essays",
          "To make answers longer",
        ],
        correctIndex: 1,
        explanation: "Checking edge cases catches the most common mistakes immediately.",
      },
      {
        question: "[Preview] In the PS02 self-improvement loop, what gates a new agent version?",
        options: [
          "Random selection",
          "Manual copy-paste",
          "Dev improvement delta plus held-out regression & cost checks",
          "Prompt length alone",
        ],
        correctIndex: 2,
        explanation: "Only candidates passing the promotion gate and held-out check are promoted.",
      },
      {
        question: "[Preview] What happens when a newly proposed agent version degrades performance?",
        options: [
          "It replaces the baseline anyway",
          "The evaluator is deleted",
          "It is rejected or rolled back to the last known-good version",
          "All traces are erased",
        ],
        correctIndex: 2,
        explanation: "Immutable version pointers allow instant rollback to a known-good snapshot.",
      },
    ];

    return session.attachCookie(
      NextResponse.json(
        {
          isPreview: true,
          providerUsed: "preview-fallback",
          quiz: {
            id: `preview-quiz-${Date.now()}`,
            title: `${label} (Preview Quiz)`,
            subject: subject || "General",
            difficulty,
            questions: bank.slice(0, previewCount).map((q, i) => ({
              id: `pq-${i + 1}`,
              ...q,
            })),
            createdAt: new Date().toISOString(),
          },
        },
        { status: 200, headers: rateLimitHeaders(rl) }
      )
    );
  }

  const promptText = [
    `Create an engaging multiple-choice study quiz with EXACTLY ${questionCount} questions.`,
    `Subject: ${subject}`,
    topic ? `Topic focus: ${topic}` : "",
    `Difficulty: ${difficulty}`,
    noteText ? `Study notes:\n"""\n${noteText}\n"""` : "",
    fileParts.length > 0
      ? `Base the questions accurately on the ${fileParts.length} attached note image(s)/PDF(s).`
      : "",
    "Rules:",
    "- Each question must have exactly 4 concise, plausible options.",
    "- `correctIndex` must be 0, 1, 2, or 3.",
    "- Include a short, clear 1-2 sentence `explanation` for why the right answer is correct.",
    "- Return ONLY valid JSON (no markdown commentary) in this shape:",
    JSON.stringify(
      {
        title: "Quiz Title",
        subject,
        questions: [
          {
            question: "Clear question text?",
            options: ["Option A", "Option B", "Option C", "Option D"],
            correctIndex: 0,
            explanation: "Short explanation of why Option A is correct.",
          },
        ],
      },
      null,
      2
    ),
  ]
    .filter(Boolean)
    .join("\n");

  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      const result = await generateText({
        model: candidate.model,
        abortSignal: AbortSignal.timeout(GENERATE_TIMEOUT_MS),
        messages: [
          {
            role: "user",
            content: [...fileParts, { type: "text", text: promptText }],
          },
        ],
      });

      const parsed = extractJsonObject(result.text);
      const validated = QuizPayloadSchema.safeParse(parsed);
      if (!validated.success) {
        lastError = new Error(
          `Invalid quiz JSON from ${candidate.id}: ${validated.error.issues[0]?.message ?? "schema mismatch"}`
        );
        continue;
      }

      const res = NextResponse.json(
        {
          quiz: {
            id: `quiz-${Date.now()}`,
            title: validated.data.title,
            subject: validated.data.subject || subject,
            difficulty,
            questions: validated.data.questions.map((q, idx) => ({
              id: `q-${idx + 1}`,
              ...q,
            })),
            createdAt: new Date().toISOString(),
          },
          providerUsed: candidate.id,
        },
        { headers: rateLimitHeaders(rl) }
      );
      return session.attachCookie(res);
    } catch (err) {
      lastError = err;
    }
  }

  return NextResponse.json(
    {
      error:
        lastError instanceof Error
          ? `Could not generate quiz: ${lastError.message}`
          : "Quiz generation failed.",
    },
    { status: 502, headers: rateLimitHeaders(rl) }
  );
}
