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
import {
  GeneratedFlashcardPayloadSchema,
  type VisualFlashcard,
} from "@/lib/study/visualFlashcard";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_FILES = 10;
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

interface ModelCandidate {
  id: string;
  model: LanguageModel;
}

function buildCandidates(hasImages: boolean): ModelCandidate[] {
  const candidates: ModelCandidate[] = [];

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
      candidates.push({
        id: `omniroute:${modelName}`,
        model: omniModel,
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

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  // Strip markdown code fences if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("Model output did not contain a valid JSON object.");
  }
}

function buildFlashcardPrompt(opts: {
  subject?: string;
  chapter?: string;
  noteText?: string;
  cardCount?: string;
  pageCount: number;
}): string {
  const countInstruction =
    opts.cardCount && opts.cardCount !== "auto"
      ? `Generate EXACTLY ${opts.cardCount} visual revision flashcards.`
      : "Generate between 2 and 6 visual revision flashcards covering all key topics in the notes (fewer if the notes are brief, more if multi-page).";

  const contextLines: string[] = [];
  if (opts.subject?.trim()) contextLines.push(`Subject hint: ${opts.subject.trim()}`);
  if (opts.chapter?.trim()) contextLines.push(`Chapter hint: ${opts.chapter.trim()}`);
  if (opts.pageCount > 0) {
    contextLines.push(`Attached handwritten note pages: ${opts.pageCount}`);
  }

  return [
    "You are an expert visual study-note designer who transforms messy handwritten student notes into gorgeous, structured, handwritten-style revision flashcards (like MARKS Revision Flash Cards).",
    ...contextLines,
    countInstruction,
    "",
    "STRICT DESIGN STYLE RULES:",
    "- Each flashcard represents ONE focused concept/topic from the notes (e.g., 'Charge', 'Electric Field', 'Newton's 2nd Law', 'SN1 vs SN2', 'Quadratic Roots').",
    "- Each card has 2 to 4 numbered sections (`number`: 1, 2, 3, 4) with short pastel-badge titles.",
    "- Rotate section `color` values cleanly across: 'blue', 'green', 'purple', 'orange', 'pink', 'teal'.",
    "- Keep bullet points super crisp, scannable, and accurate to the submitted notes. Wrap key terms to highlight in single asterisks `*like this*` and bold terms in double asterisks `**like this**`. Write math/physics/chem formulas in LaTeX (`$...$` inline or bare LaTeX in the `formula` field).",
    "- Use `examples` (sticky-note taped box) whenever a section lists examples, materials, cases, or exceptions.",
    "- Use `callout` (yellow highlighter strip) for a short memorable rule or intuition inside a section.",
    "- Use `formula` (boxed equation) for any key formula, identity, or law, with an optional `formulaNote` defining symbols.",
    "- Use `diagram` ONLY when helpful, picking the best `kind` from:",
    "  'none' | 'charge_interaction' | 'induction' | 'field_lines' | 'flux_area' | 'conductor_sphere' | 'triangle_relation' | 'vector_arrows' | 'axis_graph' | 'flow_steps' | 'compare_pair'",
    "  Provide 2-4 concise `labels` for flow_steps / compare_pair / triangle_relation / vector_arrows / axis_graph.",
    "- Every card should include a `rememberBox` (`title`: 'Remember', `points`: 2 to 3 crisp checkmark takeaways with `*key words*`).",
    "- Do NOT invent content unrelated to the submitted notes. Preserve exact definitions, formulas, and examples from the notes.",
    "",
    opts.noteText?.trim()
      ? `Additional typed/pasted notes:\n"""\n${opts.noteText.trim()}\n"""\n`
      : "",
    "RETURN ONLY a single valid JSON object (no markdown commentary, no prose outside JSON) matching this exact shape:",
    JSON.stringify(
      {
        subject: "Phy | Chem | Math | Bio | CS | Other",
        chapter: "Chapter Name",
        cards: [
          {
            topicGroup: "Subtopic Group Name",
            title: "Short Card Title",
            accentColor: "blue",
            sections: [
              {
                number: 1,
                title: "Concept Name",
                color: "blue",
                bullets: ["Short point with *key phrase* and **term**."],
                formula: "optional LaTeX equation without surrounding $$",
                formulaNote: "optional symbol legend",
                callout: "optional 1-line rule to highlight",
                examples: {
                  title: "Examples",
                  items: ["Example 1", "Example 2"],
                },
                diagram: {
                  kind: "flow_steps",
                  labels: ["Step 1", "Step 2", "Step 3"],
                  caption: "optional short caption",
                },
              },
            ],
            rememberBox: {
              title: "Remember",
              points: ["Quick takeaway with *highlight*."],
            },
          },
        ],
      },
      null,
      2
    ),
  ]
    .filter((line) => line !== undefined)
    .join("\n");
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
      { error: "Expected multipart/form-data with handwritten notes or text." },
      { status: 400 }
    );
  }

  const rawEntries = [
    ...formData.getAll("files"),
    ...formData.getAll("file"),
  ].filter((entry): entry is File => entry instanceof File && entry.size > 0);

  const noteText =
    typeof formData.get("noteText") === "string"
      ? (formData.get("noteText") as string)
      : "";
  const subject =
    typeof formData.get("subject") === "string"
      ? (formData.get("subject") as string)
      : "";
  const chapter =
    typeof formData.get("chapter") === "string"
      ? (formData.get("chapter") as string)
      : "";
  const cardCount =
    typeof formData.get("cardCount") === "string"
      ? (formData.get("cardCount") as string)
      : "auto";

  if (rawEntries.length === 0 && !noteText.trim()) {
    return NextResponse.json(
      {
        error:
          "Please upload at least one photo/PDF of handwritten notes or paste note text.",
      },
      { status: 400 }
    );
  }

  if (rawEntries.length > MAX_FILES) {
    return NextResponse.json(
      { error: `Too many pages (${rawEntries.length}). Maximum is ${MAX_FILES}.` },
      { status: 400 }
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
        { status: 400 }
      );
    }

    const mediaType = resolveMediaType(file);
    if (!mediaType) {
      return NextResponse.json(
        {
          error: `Unsupported file type for "${file.name}". Use PNG, JPG, WEBP, HEIC, or PDF.`,
        },
        { status: 400 }
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    fileParts.push({
      type: "file",
      data: bytes,
      mediaType,
    });
  }

  const candidates = buildCandidates(fileParts.length > 0);
  if (candidates.length === 0) {
    const chTitle = chapter || (noteText ? noteText.slice(0, 32) : "Study Notes");
    const previewCard: VisualFlashcard = {
      id: `preview-fc-${Date.now()}`,
      subject: subject || "Other",
      chapter: `${chTitle} (Preview)`,
      topicGroup: "Preview Mode",
      title: `Quick Overview · ${chTitle}`,
      subtitle: "Configure an API key in .env.local to generate cards from your real notes",
      accentColor: "green",
      sections: [
        {
          number: 1,
          title: "Core Concept",
          color: "green",
          bullets: [
            noteText.trim()
              ? noteText.trim().slice(0, 140)
              : "Upload handwritten notes or paste text with a Gemini/OmniRoute key to generate full visual cards.",
            "This preview lets you explore the handwritten canvas layout without API keys.",
          ],
          callout: "Set GOOGLE_GENERATIVE_AI_API_KEY or omniroute_key in .env.local for live generation.",
        },
        {
          number: 2,
          title: "Active Recall Check",
          color: "teal",
          bullets: [
            "Close the card and recall the 2–3 main formulas or definitions from memory.",
            "Mark Need Revision or Memorize to track mastery progress.",
          ],
        },
      ],
      rememberBox: {
        title: "Remember",
        points: [
          "Preview deck generated locally (no API key configured).",
          "Once configured, cards include extracted formulas, examples & doodles.",
        ],
      },
      status: "unseen",
      bookmarked: false,
      isSample: true,
      createdAt: new Date().toISOString(),
    };

    return session.attachCookie(
      NextResponse.json(
        {
          isPreview: true,
          providerUsed: "preview-fallback",
          cards: [previewCard],
        },
        { status: 200, headers: rateLimitHeaders(rl) }
      )
    );
  }

  const promptText = buildFlashcardPrompt({
    subject,
    chapter,
    noteText,
    cardCount,
    pageCount: fileParts.length,
  });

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

      const parsedJson = extractJsonObject(result.text);
      const validated = GeneratedFlashcardPayloadSchema.safeParse(parsedJson);
      if (!validated.success) {
        lastError = new Error(
          `Invalid flashcard structure from ${candidate.id}: ${validated.error.issues[0]?.message ?? "schema mismatch"}`
        );
        continue;
      }

      const nowIso = new Date().toISOString();
      const resolvedSubject = subject.trim() || validated.data.subject || "Other";
      const resolvedChapter = chapter.trim() || validated.data.chapter || "Study Notes";
      const sourceNoteTitle =
        rawEntries.length === 1
          ? rawEntries[0].name
          : rawEntries.length > 1
            ? `${rawEntries.length} handwritten pages`
            : "Pasted notes";

      const cards: VisualFlashcard[] = validated.data.cards.map((card, idx) => ({
        id: `vcard-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        subject: resolvedSubject,
        chapter: resolvedChapter,
        topicGroup: card.topicGroup,
        title: card.title,
        subtitle: card.subtitle,
        accentColor: card.accentColor,
        sections: card.sections,
        rememberBox: card.rememberBox,
        status: "unseen",
        bookmarked: false,
        sourceNoteTitle,
        createdAt: nowIso,
      }));

      const res = NextResponse.json(
        {
          cards,
          subject: resolvedSubject,
          chapter: resolvedChapter,
          providerUsed: candidate.id,
        },
        { headers: rateLimitHeaders(rl) }
      );
      return session.attachCookie(res);
    } catch (error) {
      lastError = error;
    }
  }

  const message =
    lastError instanceof Error
      ? lastError.message
      : "Flashcard generation failed across all configured providers.";
  return NextResponse.json(
    { error: `Could not generate flashcards: ${message}` },
    { status: 502, headers: rateLimitHeaders(rl) }
  );
}
