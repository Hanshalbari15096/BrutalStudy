import { NextRequest, NextResponse } from "next/server";
import { generateText, type LanguageModel } from "ai";
import { google } from "@ai-sdk/google";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";
import { createFccLanguageModel, getFccConfig } from "@/lib/ai/fcc";
import {
  createOmniRouteLanguageModel,
  getOmniRouteConfig,
} from "@/lib/ai/omniroute";
import {
  checkRateLimit,
  extractClientIdentifier,
  rateLimitExceededResponse,
  rateLimitHeaders,
} from "@/lib/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_FILES = 10;
const MAX_TOTAL_BYTES = 15 * 1024 * 1024;
const OCR_TIMEOUT_MS = 25_000;

const ALLOWED_MEDIA_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
]);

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

interface OcrCandidate {
  id: string;
  model: LanguageModel;
}

function buildOcrCandidates(): OcrCandidate[] {
  const candidates: OcrCandidate[] = [];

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
    const visionModel = createOmniRouteLanguageModel("auto/best-vision");
    if (visionModel) {
      candidates.push({
        id: "omniroute:auto/best-vision",
        model: visionModel,
      });
    }
  }

  const fcc = getFccConfig();
  if (fcc.enabled) {
    const fccModel = createFccLanguageModel(fcc.defaultModel);
    if (fccModel) {
      candidates.push({
        id: `fcc:${fcc.defaultModel}`,
        model: fccModel,
      });
    }
  }

  return candidates;
}

function buildOcrPrompt(pageCount: number, title?: string): string {
  const titleLine = title?.trim()
    ? `Assignment title context: "${title.trim()}".\n`
    : "";
  const pageHint =
    pageCount > 1
      ? `There are ${pageCount} attached pages in order. Label each section "--- Page N ---" in order.`
      : "There is 1 attached page.";

  return [
    "You are a precision academic handwriting OCR engine for student assignments.",
    titleLine + pageHint,
    "Transcribe ALL handwritten and printed content verbatim without solving, grading, or correcting errors in the student's work.",
    "Formatting rules:",
    "- Preserve question numbers, headings, bullet lists, and crossed-out attempts (mark crossed-out lines with [crossed out: ...]).",
    "- Render mathematical formulas, symbols, fractions, integrals, matrices, and Greek letters cleanly in LaTeX ($...$ inline or $$...$$ display).",
    "- Render code snippets inside fenced ``` code blocks preserving indentation.",
    "- Briefly describe labeled diagrams, circuits, trees, or graphs inline as [Diagram: ...].",
    "- If a word or symbol is genuinely illegible, write [illegible] instead of guessing silently.",
    "Return ONLY the transcribed text — no preamble or commentary.",
  ].join("\n");
}

export async function POST(req: NextRequest) {
  const session = await getOrCreateGuestSession();
  const rl = await checkRateLimit(
    "chat",
    extractClientIdentifier(req, session.userId),
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl);
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data with image or PDF files." },
      { status: 400 },
    );
  }

  const rawEntries = [
    ...formData.getAll("files"),
    ...formData.getAll("file"),
  ].filter((entry): entry is File => entry instanceof File && entry.size > 0);

  if (rawEntries.length === 0) {
    return NextResponse.json(
      { error: "No image or PDF files uploaded for OCR." },
      { status: 400 },
    );
  }

  if (rawEntries.length > MAX_FILES) {
    return NextResponse.json(
      { error: `Too many pages (${rawEntries.length}). Maximum is ${MAX_FILES}.` },
      { status: 400 },
    );
  }

  let totalBytes = 0;
  const fileParts: Array<{
    type: "file";
    data: Uint8Array;
    mediaType: string;
  }> = [];

  for (const file of rawEntries) {
    totalBytes += file.size;
    if (totalBytes > MAX_TOTAL_BYTES) {
      return NextResponse.json(
        { error: "Total upload size exceeds 15 MB limit." },
        { status: 400 },
      );
    }

    const mediaType = resolveMediaType(file);
    if (!mediaType) {
      return NextResponse.json(
        {
          error: `Unsupported file type for "${file.name}". Use PNG, JPG, WEBP, HEIC, or PDF.`,
        },
        { status: 400 },
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    fileParts.push({
      type: "file" as const,
      data: bytes,
      mediaType,
    });
  }

  const candidates = buildOcrCandidates();
  if (candidates.length === 0) {
    return session.attachCookie(
      NextResponse.json(
        {
          isPreview: true,
          providerUsed: "preview-fallback",
          pageCount: fileParts.length,
          text:
            "[Preview OCR — no API key configured]\n\nRegularization adds a penalty term (L1 or L2) to the loss function to prevent overfitting and keep model weights bounded.\n\nSet GOOGLE_GENERATIVE_AI_API_KEY or OmniRoute in .env.local to extract text from your real handwritten uploads.",
        },
        { status: 200, headers: rateLimitHeaders(rl) }
      )
    );
  }

  const titleEntry = formData.get("title");
  const title = typeof titleEntry === "string" ? titleEntry : undefined;
  const promptText = buildOcrPrompt(fileParts.length, title);

  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      const result = await generateText({
        model: candidate.model,
        abortSignal: AbortSignal.timeout(OCR_TIMEOUT_MS),
        messages: [
          {
            role: "user",
            content: [...fileParts, { type: "text", text: promptText }],
          },
        ],
      });

      const transcribed = result.text.trim();
      if (!transcribed) {
        lastError = new Error(`${candidate.id} returned empty transcription.`);
        continue;
      }

      const res = NextResponse.json(
        {
          text: transcribed,
          providerUsed: candidate.id,
          pageCount: fileParts.length,
        },
        { headers: rateLimitHeaders(rl) },
      );
      return session.attachCookie(res);
    } catch (error) {
      lastError = error;
    }
  }

  const message =
    lastError instanceof Error
      ? lastError.message
      : "Handwriting OCR failed across all configured providers.";
  return NextResponse.json(
    { error: `OCR extraction failed: ${message}` },
    { status: 502, headers: rateLimitHeaders(rl) },
  );
}
