"use client";

import { FileText, Upload, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChangeEvent, FormEvent, useRef, useState } from "react";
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
  const [isExtracting, setIsExtracting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const reduceMotion = useReducedMotion();

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setExtractError(null);
    setIsExtracting(true);
    setFileName(file.name);

    try {
      const lower = file.name.toLowerCase();
      let extracted = "";
      if (lower.endsWith(".pdf")) {
        extracted = await extractPdfText(file);
      } else {
        extracted = await file.text();
      }

      if (!extracted.trim()) {
        haptic.error();
        setExtractError("No readable text found in that file. Please paste it manually.");
      } else {
        haptic.success();
        setSubmissionText(extracted);
        if (!title.trim()) {
          setTitle(file.name.replace(/\.[^.]+$/, ""));
        }
      }
    } catch {
      haptic.error();
      setExtractError("Failed to read file. Try a .txt, .md, or text-based .pdf file.");
    } finally {
      setIsExtracting(false);
    }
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
    setExtractError(null);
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
        <div className="border-b border-[#E6E2EC] bg-white px-4 py-3 flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-sm tracking-tight text-[#141216]">
              Assignment Grader · Upload or Paste
            </h2>
            <p className="font-mono text-[11px] text-[#6B6671]">
              Supports .txt, .md, and client-side .pdf text extraction
            </p>
          </div>
          <button
            type="button"
            aria-label="Close grader modal"
            onClick={onClose}
            className="rounded-lg border border-[#E6E2EC] bg-white p-1.5 text-[#6B6671] hover:text-[#141216] hover:bg-[#FAF9FB] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-4 space-y-3.5 overflow-y-auto bg-[#FAF9FB]"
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
            <div className="flex items-center justify-between mb-1">
              <span className="font-mono text-[11px] font-bold uppercase">
                Upload File (.txt, .md, .pdf)
              </span>
              {fileName ? (
                <span className="rounded-md font-mono text-[10px] font-semibold bg-[#F2E5F6] text-[#4B2354] px-2 py-0.5 inline-flex items-center gap-1">
                  <FileText className="h-3 w-3" />
                  {fileName}
                </span>
              ) : null}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.pdf,.csv,.py,.js,.ts,.java,.cpp"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isExtracting}
              className="brutal-btn cursor-pointer w-full bg-white py-2 px-3 text-xs inline-flex items-center justify-center gap-2"
            >
              <Upload className="h-4 w-4" strokeWidth={2.5} />
              {isExtracting
                ? "Extracting file text..."
                : "Choose .txt / .md / .pdf File"}
            </button>
            {extractError ? (
              <p className="mt-1 font-mono text-[11px] font-bold text-accent-jugaad">
                {extractError}
              </p>
            ) : null}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="grader-submission"
                className="font-mono text-[11px] font-bold uppercase"
              >
                Submission Text *
              </label>
              <span className="font-mono text-[10px] text-ink/70">
                {submissionText.length} chars
              </span>
            </div>
            <textarea
              id="grader-submission"
              rows={6}
              required
              value={submissionText}
              onChange={(e) => setSubmissionText(e.target.value)}
              placeholder="Paste your essay, code, math derivation, or short answers here..."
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

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E6E2EC]">
            <button
              type="button"
              onClick={onClose}
              className="brutal-btn cursor-pointer bg-white hover:bg-[#FAF9FB] text-[#141216] px-4 py-2 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!submissionText.trim() || isExtracting}
              className="brutal-btn cursor-pointer bg-[#4B2354] hover:bg-[#5C2D67] text-white border-[#4B2354] px-5 py-2 text-xs disabled:opacity-40"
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
