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
            className="brutal-card w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden"
          >
        <div className="border-b border-[#DFE5DA] bg-white px-4 py-3 flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-sm tracking-tight text-[#1B251A]">
              Assignment Grader · Upload, Scan, or Paste
            </h2>
            <p className="font-mono text-[11px] text-[#667263]">
              Handwriting OCR for photos &amp; scanned PDFs, plus .txt, .md, and code files
            </p>
          </div>
          <button
            type="button"
            aria-label="Close grader modal"
            onClick={onClose}
            className="rounded-lg border border-[#DFE5DA] bg-white p-1.5 text-[#667263] hover:text-[#1B251A] hover:bg-[#F5F9F2] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          onPaste={(e) => void handlePaste(e)}
          className="p-4 space-y-3.5 overflow-y-auto bg-[#F5F9F2]"
        >
          <div>
            <label
              htmlFor="grader-title"
              className="block font-mono text-[11px] font-bold uppercase mb-1"
            >
              Assignment Title
            </label>
            <input
              id="grader-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. OS Deadlocks Essay / Binary Search Solution"
              className="brutal-input w-full px-3 py-2 text-xs font-semibold"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
              <span className="font-mono text-[11px] font-bold uppercase text-[#1B251A]">
                Upload Pages, Photos, or Docs
              </span>
              <div className="flex items-center gap-1.5">
                {ocrStatus ? (
                  <span className="rounded-md font-mono text-[10px] font-semibold bg-[#E9F3E4] text-[#4D6943] px-2 py-0.5 inline-flex items-center gap-1">
                    {isExtracting ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ScanText className="h-3 w-3" />
                    )}
                    {ocrStatus}
                  </span>
                ) : fileName ? (
                  <span className="rounded-md font-mono text-[10px] font-semibold bg-[#E9F3E4] text-[#4D6943] px-2 py-0.5 inline-flex items-center gap-1">
                    <FileText className="h-3 w-3" />
                    {fileName}
                  </span>
                ) : null}
              </div>
            </div>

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

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isExtracting}
                className="brutal-btn cursor-pointer w-full bg-white hover:bg-[#F5F9F2] py-2 px-3 text-xs inline-flex items-center justify-center gap-2"
              >
                {isExtracting ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#4D6943]" />
                ) : (
                  <Upload className="h-4 w-4 text-[#4D6943]" strokeWidth={2.2} />
                )}
                {isExtracting
                  ? "Running Handwriting OCR..."
                  : "Upload Handwritten Photos / PDF / Code"}
              </button>
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                disabled={isExtracting}
                className="brutal-btn cursor-pointer bg-[#E9F3E4] hover:bg-[#E2EFDC] text-[#4D6943] border-[#4D6943]/25 py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5"
              >
                <Camera className="h-4 w-4" strokeWidth={2.2} />
                Take Photo
              </button>
            </div>

            <p className="mt-1.5 font-mono text-[10px] text-[#667263]">
              Tip: Select multiple notebook pages at once, paste a screenshot (Ctrl+V), or upload a scanned PDF.
            </p>

            {ocrPreviews.length > 0 ? (
              <div className="mt-2.5 flex items-center gap-2 overflow-x-auto pb-1">
                {ocrPreviews.map((preview, idx) => (
                  <div
                    key={preview.id}
                    className="relative shrink-0 w-16 h-20 rounded-md border border-[#DFE5DA] overflow-hidden bg-[#F5F9F2]"
                    title={preview.name}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={preview.url}
                      alt={`Page ${idx + 1}: ${preview.name}`}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-0.5 right-0.5 rounded bg-[#1B251A]/80 text-white font-mono text-[9px] px-1">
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
                  className="shrink-0 inline-flex items-center gap-1 rounded-md border border-[#DFE5DA] px-2 py-1 text-[10px] font-mono text-[#667263] hover:text-[#1B251A] hover:bg-[#F5F9F2] cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear scans
                </button>
              </div>
            ) : null}

            {extractError ? (
              <p className="mt-1.5 rounded-md bg-[#E9F3E4] border border-[#4D6943]/20 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#4D6943]">
                {extractError}
              </p>
            ) : null}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="grader-submission"
                className="font-mono text-[11px] font-bold uppercase text-[#1B251A]"
              >
                Submission Text (Review OCR before grading) *
              </label>
              <div className="flex items-center gap-2">
                {submissionText ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSubmissionText("");
                      setOcrStatus(null);
                      setFileName(null);
                      clearPreviews();
                    }}
                    className="font-mono text-[10px] text-[#4D6943] hover:underline cursor-pointer"
                  >
                    Clear text
                  </button>
                ) : null}
                <span className="font-mono text-[10px] text-[#667263]">
                  {submissionText.length} chars
                </span>
              </div>
            </div>
            <textarea
              id="grader-submission"
              rows={6}
              required
              value={submissionText}
              onChange={(e) => setSubmissionText(e.target.value)}
              placeholder="Upload a photo of handwritten pages, paste an image (Ctrl+V), or type/paste your answers here..."
              className="brutal-input w-full px-3 py-2 text-xs font-medium resize-y"
            />
          </div>

          <div>
            <label
              htmlFor="grader-rubric"
              className="block font-mono text-[11px] font-bold uppercase mb-1"
            >
              Optional Rubric (leave blank for default 40/25/20/15 academic rubric)
            </label>
            <textarea
              id="grader-rubric"
              rows={2}
              value={rubricText}
              onChange={(e) => setRubricText(e.target.value)}
              placeholder="e.g. Correctness 50 pts, Time Complexity 25 pts, Code Clarity 25 pts"
              className="brutal-input w-full px-3 py-2 text-xs font-medium resize-y"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#DFE5DA]">
            <button
              type="button"
              onClick={onClose}
              className="brutal-btn cursor-pointer bg-white hover:bg-[#F5F9F2] text-[#1B251A] px-4 py-2 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!submissionText.trim() || isExtracting}
              className="brutal-btn cursor-pointer bg-[#4D6943] hover:bg-[#405A37] text-white border-[#4D6943] px-5 py-2 text-xs disabled:opacity-40"
            >
              Grade Assignment
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
