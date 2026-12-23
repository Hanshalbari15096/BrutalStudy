"use client";

import { Camera, FileText, Loader2, ScanText, Trash2, Upload, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ChangeEvent,
  ClipboardEvent,
  FormEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { haptic } from "@/lib/haptics";
import { MOTION_EASE_OUT } from "@/lib/motion/tokens";

interface GraderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmitAssignment: (payload: {
    title: string;
    submissionText: string;
    rubricText: string;
  }) => void;
}

interface OcrPreview {
  id: string;
  name: string;
  url: string;
}

const MAX_SCAN_PDF_PAGES = 6;
const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif"];

type RubricPresetKey = "academic" | "code" | "essay";

const RUBRIC_PRESETS: Record<
  RubricPresetKey,
  {
    label: string;
    promptText: string;
    weights: Array<{ label: string; pct: number; color: string }>;
  }
> = {
  academic: {
    label: "Academic",
    promptText: "Correctness 40%, Clarity 25%, Depth & Reasoning 20%, Edge Cases 15%",
    weights: [
      { label: "Correctness", pct: 40, color: "#21261E" },
      { label: "Clarity", pct: 25, color: "#4A6143" },
      { label: "Depth", pct: 20, color: "#7D9973" },
      { label: "Edge Cases", pct: 15, color: "#C9975A" },
    ],
  },
  code: {
    label: "Code",
    promptText: "Correctness 50%, Time/Space Complexity 25%, Cleanliness 15%, Edge Cases 10%",
    weights: [
      { label: "Correctness", pct: 50, color: "#21261E" },
      { label: "Complexity", pct: 25, color: "#4A6143" },
      { label: "Cleanliness", pct: 15, color: "#7D9973" },
      { label: "Edge Cases", pct: 10, color: "#C9975A" },
    ],
  },
  essay: {
    label: "Essay",
    promptText: "Thesis 30%, Evidence 30%, Structure 25%, Tone & Clarity 15%",
    weights: [
      { label: "Thesis", pct: 30, color: "#21261E" },
      { label: "Evidence", pct: 30, color: "#4A6143" },
      { label: "Structure", pct: 25, color: "#7D9973" },
      { label: "Tone", pct: 15, color: "#C9975A" },
    ],
  },
};

function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  const lower = file.name.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

async function extractPdfText(file: File): Promise<string> {
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .filter(Boolean);
    pages.push(strings.join(" "));
  }
  return pages.join("\n\n").trim();
}

async function renderPdfPagesToImages(file: File): Promise<File[]> {
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const limit = Math.min(pdf.numPages, MAX_SCAN_PDF_PAGES);
  const baseName = file.name.replace(/\.[^.]+$/, "") || "scanned-assignment";

  const rendered: File[] = [];
  for (let i = 1; i <= limit; i += 1) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.75 });
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) continue;

    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    await page.render({ canvasContext: context, viewport, canvas }).promise;

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (blob) {
      rendered.push(
        new File([blob], `${baseName}-page-${i}.png`, { type: "image/png" }),
      );
    }
  }
  return rendered;
}

export function GraderModal({
  isOpen,
  onClose,
  onSubmitAssignment,
}: GraderModalProps) {
  const [title, setTitle] = useState("");
  const [submissionText, setSubmissionText] = useState("");
  const [rubricText, setRubricText] = useState("");
  const [rubricPreset, setRubricPreset] = useState<RubricPresetKey>("academic");
  const [fileName, setFileName] = useState<string | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [ocrPreviews, setOcrPreviews] = useState<OcrPreview[]>([]);
  const previewsRef = useRef<OcrPreview[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    previewsRef.current = ocrPreviews;
  }, [ocrPreviews]);

  useEffect(() => {
    return () => {
      for (const preview of previewsRef.current) {
        URL.revokeObjectURL(preview.url);
      }
    };
  }, []);

  function clearPreviews() {
    for (const preview of previewsRef.current) {
      URL.revokeObjectURL(preview.url);
    }
    setOcrPreviews([]);
  }

  async function runHandwritingOcr(
    imageFiles: File[],
    sourceLabel: string,
    autoTitle?: string,
  ) {
    if (imageFiles.length === 0) return;

    const newPreviews: OcrPreview[] = imageFiles.map((file, idx) => ({
      id: `${Date.now()}-${idx}-${file.name}`,
      name: file.name,
      url: URL.createObjectURL(file),
    }));
    setOcrPreviews((prev) => [...prev, ...newPreviews]);
    setOcrStatus(
      `Scanning ${imageFiles.length} ${
        imageFiles.length === 1 ? "page" : "pages"
      } with OCR...`,
    );

    const formData = new FormData();
    for (const img of imageFiles) {
      formData.append("files", img);
    }
    if (title.trim() || autoTitle) {
      formData.append("title", title.trim() || autoTitle || "");
    }

    const res = await fetch("/api/grader/ocr", {
      method: "POST",
      body: formData,
    });
    const data = (await res.json().catch(() => ({}))) as {
      text?: string;
      providerUsed?: string;
      pageCount?: number;
      error?: string;
    };

    if (!res.ok || !data.text?.trim()) {
      throw new Error(
        data.error || "Handwriting OCR could not extract text from the image.",
      );
    }

    const transcribed = data.text.trim();
    setSubmissionText((prev) =>
      prev.trim() ? `${prev.trim()}\n\n${transcribed}` : transcribed,
    );
    if (!title.trim() && autoTitle) {
      setTitle(autoTitle);
    }

    const pages = data.pageCount ?? imageFiles.length;
    const providerNote = data.providerUsed
      ? ` · ${data.providerUsed.replace(/^[^:]+:/, "")}`
      : "";
    setFileName(sourceLabel);
    setOcrStatus(
      `OCR ready · ${pages} ${pages === 1 ? "page" : "pages"}${providerNote}`,
    );
  }

  async function processFiles(files: File[]) {
    if (files.length === 0) return;

    setExtractError(null);
    setIsExtracting(true);

    try {
      const imageFiles = files.filter(isImageFile);
      const docFiles = files.filter((file) => !isImageFile(file));

      if (docFiles.length > 0) {
        for (const doc of docFiles) {
          const lower = doc.name.toLowerCase();
          const autoTitle = doc.name.replace(/\.[^.]+$/, "");
          if (lower.endsWith(".pdf")) {
            setOcrStatus(`Checking text layer in ${doc.name}...`);
            const extracted = await extractPdfText(doc);
            if (extracted.replace(/\s+/g, "").length >= 25) {
              setSubmissionText((prev) =>
                prev.trim() ? `${prev.trim()}\n\n${extracted}` : extracted,
              );
              setFileName(doc.name);
              setOcrStatus(`PDF text extracted (${doc.name})`);
              if (!title.trim()) setTitle(autoTitle);
            } else {
              setOcrStatus(`Scanned PDF detected — rendering pages for OCR...`);
              const pageImages = await renderPdfPagesToImages(doc);
              if (pageImages.length === 0) {
                throw new Error(
                  "No readable text or renderable pages found in that PDF.",
                );
              }
              await runHandwritingOcr(
                pageImages,
                `${doc.name} (OCR)`,
                autoTitle,
              );
            }
          } else {
            const text = await doc.text();
            if (!text.trim()) {
              throw new Error(`No readable text found in "${doc.name}".`);
            }
            setSubmissionText((prev) =>
              prev.trim() ? `${prev.trim()}\n\n${text.trim()}` : text.trim(),
            );
            setFileName(doc.name);
            setOcrStatus(`Loaded ${doc.name}`);
            if (!title.trim()) setTitle(autoTitle);
          }
        }
      }

      if (imageFiles.length > 0) {
        const label =
          imageFiles.length === 1
            ? imageFiles[0].name
            : `${imageFiles.length} handwritten pages`;
        const autoTitle =
          imageFiles.length === 1
            ? imageFiles[0].name.replace(/\.[^.]+$/, "")
            : "Handwritten Assignment";
        await runHandwritingOcr(imageFiles, label, autoTitle);
      }

      haptic.success();
    } catch (error) {
      haptic.error();
      setOcrStatus(null);
      setExtractError(
        error instanceof Error
          ? error.message
          : "Failed to read file. Try a clear photo, .pdf, .txt, or .md file.",
      );
    } finally {
      setIsExtracting(false);
    }
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = "";
    await processFiles(selected);
  }

  async function handlePaste(e: ClipboardEvent<HTMLFormElement>) {
    const items = Array.from(e.clipboardData?.items ?? []);
    const pastedImages: File[] = [];
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          const ext = file.type.split("/")[1] || "png";
          pastedImages.push(
            new File([file], `pasted-page-${Date.now()}.${ext}`, {
              type: file.type,
            }),
          );
        }
      }
    }
    if (pastedImages.length === 0) return;
    e.preventDefault();
    await processFiles(pastedImages);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!submissionText.trim()) return;
    haptic.press();
    onSubmitAssignment({
      title: title.trim() || "Untitled Assignment",
      submissionText: submissionText.trim(),
      rubricText: rubricText.trim(),
    });
    setTitle("");
    setSubmissionText("");
    setRubricText("");
    setFileName(null);
    setOcrStatus(null);
    setExtractError(null);
    clearPreviews();
    onClose();
  }

  return (
    <AnimatePresence>
      {isOpen ? (
        <motion.div
          key="grader-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Assignment Grader Submission"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
          className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <motion.div
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.98, y: 8 }
            }
            animate={
              reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.99, y: -4 }
            }
            transition={{ duration: 0.22, ease: MOTION_EASE_OUT }}
            className="w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden rounded-[22px] border border-[#DCE4D5] bg-white shadow-[0_28px_72px_-20px_rgba(25,30,22,0.34)]"
          >
        <div className="border-b border-[#EAEFE6] bg-[#FAFBF7] px-5 py-4 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-serif-studio text-xl text-[#1C221A] leading-tight">
              Grade Assignment
            </h2>
            <p className="text-[11px] text-[#647060]">
              Handwriting OCR · PDF · Markdown · Code
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setTitle("ML Regularization Short Answer");
                setSubmissionText(
                  "Regularization adds a penalty term (L1 or L2) to the loss function to prevent overfitting and keep model weights bounded."
                );
                setRubricPreset("academic");
                setRubricText(RUBRIC_PRESETS.academic.promptText);
              }}
              className="cursor-pointer px-3 py-1 rounded-full text-[11px] font-medium bg-white border border-[#D4DFCC] hover:bg-[#EFF4EA] text-[#354B2F] transition"
            >
              Load Sample
            </button>
            <button
              type="button"
              aria-label="Close grader modal"
              onClick={onClose}
              className="rounded-full border border-[#DCE4D5] bg-white p-1.5 text-[#667263] hover:text-[#1B251A] hover:bg-[#EFF4EA] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          onPaste={(e) => void handlePaste(e)}
          className="p-5 space-y-4 overflow-y-auto bg-white"
        >
          <input
            id="grader-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title — e.g. OS Deadlocks Essay or Binary Search"
            className="w-full text-xs bg-[#FAFBF7] border border-[#E2E8DC] rounded-xl px-3.5 py-2.5 outline-none focus:border-[#4A6143] text-[#1C221A] placeholder:text-[#8A9585]"
          />

          <div className="space-y-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.png,.jpg,.jpeg,.webp,.heic,.pdf,.txt,.md,.csv,.py,.js,.ts,.java,.cpp"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isExtracting}
                className="cursor-pointer flex-1 min-w-[200px] py-2.5 px-3.5 rounded-xl border border-dashed border-[#C7D6BE] bg-[#F7FAF4] hover:bg-[#EFF4EA] text-xs font-medium text-[#2F4628] inline-flex items-center justify-center gap-2 transition"
              >
                {isExtracting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4A6143]" />
                ) : (
                  <Upload className="h-3.5 w-3.5 text-[#4A6143]" />
                )}
                {isExtracting
                  ? "Running Handwriting OCR…"
                  : "Upload Photos / PDF / Code"}
              </button>
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                disabled={isExtracting}
                className="cursor-pointer py-2.5 px-3.5 rounded-xl bg-[#EFF4EA] hover:bg-[#E1EBD8] border border-[#CFDDC6] text-xs font-medium text-[#2F4628] inline-flex items-center gap-1.5 transition"
              >
                <Camera className="h-3.5 w-3.5" />
                Scan Page
              </button>
            </div>

            {ocrStatus || fileName ? (
              <div className="flex items-center gap-2">
                <span className="rounded-full font-mono text-[10px] font-medium bg-[#EFF4EA] text-[#3C5236] border border-[#CFDDC6] px-2.5 py-0.5 inline-flex items-center gap-1">
                  {isExtracting ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <ScanText className="h-3 w-3" />
                  )}
                  {ocrStatus ?? fileName}
                </span>
              </div>
            ) : null}

            {ocrPreviews.length > 0 ? (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {ocrPreviews.map((preview, idx) => (
                  <div
                    key={preview.id}
                    className="relative shrink-0 w-16 h-20 rounded-xl border border-[#DCE4D5] overflow-hidden bg-[#FAFBF7]"
                    title={preview.name}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={preview.url}
                      alt={`Page ${idx + 1}: ${preview.name}`}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-0.5 right-0.5 rounded bg-[#21261E]/80 text-white font-mono text-[9px] px-1">
                      p{idx + 1}
                    </span>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    clearPreviews();
                    setOcrStatus(null);
                  }}
                  className="shrink-0 inline-flex items-center gap-1 rounded-full border border-[#DCE4D5] px-2.5 py-1 text-[10px] font-mono text-[#647060] hover:text-[#1C221A] hover:bg-[#FAFBF7] cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear
                </button>
              </div>
            ) : null}

            {extractError ? (
              <p className="rounded-xl bg-[#FBF2F2] border border-[#E6CACA] px-3 py-2 text-[11px] font-medium text-[#8E3B3B]">
                {extractError}
              </p>
            ) : null}
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] text-[#5F695B] mb-1">
              <span className="font-medium text-[#1C221A]">
                Submission Text{" "}
                <span className="font-normal text-[#8A9585]">
                  (review OCR before grading)
                </span>
              </span>
              <span className="font-mono text-[10.5px] text-[#647060]">
                {submissionText.length} chars
              </span>
            </div>
            <textarea
              id="grader-submission"
              rows={3}
              required
              value={submissionText}
              onChange={(e) => setSubmissionText(e.target.value)}
              placeholder="Paste your answer or upload a photo to auto-extract…"
              className="w-full text-xs bg-white border border-[#E2E8DC] rounded-xl px-3.5 py-2.5 outline-none focus:border-[#4A6143] text-[#1C221A] placeholder:text-[#8A9585] resize-y"
            />
          </div>

          {/* Visual Rubric Weight Bar */}
          <div className="rounded-xl bg-[#FAFBF7] border border-[#E4E9DF] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-semibold text-[#1C221A]">
                Rubric Preset
              </span>
              <div className="flex gap-1">
                {(["academic", "code", "essay"] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setRubricPreset(preset);
                      setRubricText(RUBRIC_PRESETS[preset].promptText);
                    }}
                    className={`cursor-pointer px-2.5 py-0.5 rounded-full text-[10.5px] font-medium capitalize transition ${
                      rubricPreset === preset
                        ? "bg-[#21261E] text-white"
                        : "bg-white border border-[#DCE4D5] text-[#5F695B] hover:bg-[#EFF4EA]"
                    }`}
                  >
                    {RUBRIC_PRESETS[preset].label}
                  </button>
                ))}
              </div>
            </div>
            <div className="h-2 rounded-full overflow-hidden flex gap-0.5">
              {RUBRIC_PRESETS[rubricPreset].weights.map((w) => (
                <div
                  key={w.label}
                  style={{ width: `${w.pct}%`, backgroundColor: w.color }}
                  className="h-full"
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[9.5px] text-[#556151]">
              {RUBRIC_PRESETS[rubricPreset].weights.map((w) => (
                <span key={w.label}>
                  {w.label} <strong>{w.pct}%</strong>
                </span>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setTitle("");
                setSubmissionText("");
                setRubricText("");
                setFileName(null);
                setOcrStatus(null);
                setExtractError(null);
                clearPreviews();
              }}
              className="cursor-pointer rounded-full px-4 py-2 text-xs text-[#5F695B] hover:bg-[#F3F5F0] transition"
            >
              Clear
            </button>
            <button
              type="submit"
              disabled={!submissionText.trim() || isExtracting}
              className="cursor-pointer rounded-full bg-[#21261E] hover:bg-[#354230] text-white px-5 py-2 text-xs font-semibold shadow-sm disabled:opacity-40 transition"
            >
              Grade Assignment →
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
