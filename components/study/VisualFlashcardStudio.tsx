"use client";

import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Camera,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  History,
  Layers,
  List,
  Loader2,
  Plus,
  Printer,
  Search,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import React, {
  ChangeEvent,
  ClipboardEvent,
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { VisualFlashcardCanvas } from "@/components/study/VisualFlashcardCanvas";
import { haptic } from "@/lib/haptics";
import { MOTION_EASE_OUT } from "@/lib/motion/tokens";
import {
  COLOR_THEMES,
  loadVisualFlashcards,
  normalizeSubjectTab,
  saveVisualFlashcards,
  type CardColor,
  type VisualFlashcard,
} from "@/lib/study/visualFlashcard";

interface VisualFlashcardStudioProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveToSm2?: (input: {
    topic: string;
    front_question: string;
    back_answer: string;
  }) => Promise<void>;
}

type StudioView = "decks" | "chapter" | "viewer" | "create";
type FilterTab = "all" | "revise" | "bookmarks" | "unseen";

interface PagePreview {
  id: string;
  file: File;
  url: string;
}

const MAX_SCAN_PDF_PAGES = 6;
const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif"];
const DECK_COLOR_ORDER: CardColor[] = [
  "blue",
  "purple",
  "orange",
  "green",
  "teal",
  "pink",
];

function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  const lower = file.name.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

async function renderPdfPagesToImages(file: File): Promise<File[]> {
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const limit = Math.min(pdf.numPages, MAX_SCAN_PDF_PAGES);
  const baseName = file.name.replace(/\.[^.]+$/, "") || "notes";

  const rendered: File[] = [];
  for (let i = 1; i <= limit; i += 1) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.65 });
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) continue;

    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    await page.render({ canvasContext: context, viewport, canvas }).promise;

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png")
    );
    if (blob) {
      rendered.push(
        new File([blob], `${baseName}-page-${i}.png`, { type: "image/png" })
      );
    }
  }
  return rendered;
}

/** Stacked card-deck container matching Screenshot #1 and #2 */
function StackedCardFrame({
  color,
  children,
  onClick,
  className = "",
}: {
  color: CardColor;
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  const theme = COLOR_THEMES[color] ?? COLOR_THEMES.blue;
  return (
    <div className={`relative pt-1 pr-3 pb-2.5 group ${className}`}>
      {/* Back stack card 2 */}
      <div
        className="absolute inset-x-0 top-2.5 bottom-0 left-3.5 right-0 rounded-2xl bg-white transition-transform duration-150 group-hover:translate-x-0.5"
        style={{ border: `1.5px solid ${theme.deckShadow2}` }}
      />
      {/* Middle stack card 1 */}
      <div
        className="absolute inset-x-0 top-1.5 bottom-1 left-2 right-1.5 rounded-2xl bg-white transition-transform duration-150 group-hover:translate-x-0.5"
        style={{ border: `1.5px solid ${theme.deckShadow1}` }}
      />
      {/* Front active card */}
      <button
        type="button"
        onClick={onClick}
        className="relative w-full text-left rounded-2xl bg-white overflow-hidden cursor-pointer transition-transform duration-150 group-hover:-translate-y-0.5 active:scale-[0.985]"
        style={{ border: `1.6px solid ${theme.border}` }}
      >
        {children}
      </button>
    </div>
  );
}

export function VisualFlashcardStudio({
  isOpen,
  onClose,
  onSaveToSm2,
}: VisualFlashcardStudioProps) {
  const reduceMotion = useReducedMotion();
  const [cards, setCards] = useState<VisualFlashcard[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const [view, setView] = useState<StudioView>("decks");
  const [subjectTab, setSubjectTab] = useState<"Phy" | "Chem" | "Math" | "Other" | "All">("All");
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null);
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [viewerIndex, setViewerIndex] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sm2SavedId, setSm2SavedId] = useState<string | null>(null);

  // Create form state
  const [noteSubject, setNoteSubject] = useState("Auto");
  const [noteChapter, setNoteChapter] = useState("");
  const [noteText, setNoteText] = useState("");
  const [inputMode, setInputMode] = useState<"file" | "text">("file");
  const [afterMode, setAfterMode] = useState<"customize" | "auto">("customize");
  const [isDragging, setIsDragging] = useState(false);
  const [cardCount, setCardCount] = useState<"auto" | "2" | "4" | "6">("auto");
  const [previews, setPreviews] = useState<PagePreview[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [generateStatus, setGenerateStatus] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const previewsRef = useRef<PagePreview[]>([]);

  useEffect(() => {
    const loaded = loadVisualFlashcards();
    setCards(loaded);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveVisualFlashcards(cards);
  }, [cards, hydrated]);

  useEffect(() => {
    previewsRef.current = previews;
  }, [previews]);

  useEffect(() => {
    return () => {
      for (const p of previewsRef.current) {
        URL.revokeObjectURL(p.url);
      }
    };
  }, []);

  // Group cards into chapters (decks)
  const decks = useMemo(() => {
    const map = new Map<
      string,
      {
        chapter: string;
        subject: string;
        subjectTab: "Phy" | "Chem" | "Math" | "Other";
        cards: VisualFlashcard[];
        topicCount: number;
        accentColor: CardColor;
        isSample: boolean;
      }
    >();

    for (const card of cards) {
      const key = card.chapter.trim();
      const existing = map.get(key);
      if (existing) {
        existing.cards.push(card);
        if (!card.isSample) existing.isSample = false;
      } else {
        const idx = map.size;
        map.set(key, {
          chapter: key,
          subject: card.subject,
          subjectTab: normalizeSubjectTab(card.subject),
          cards: [card],
          topicCount: 0,
          accentColor: card.accentColor || DECK_COLOR_ORDER[idx % DECK_COLOR_ORDER.length],
          isSample: Boolean(card.isSample),
        });
      }
    }

    const q = searchQuery.trim().toLowerCase();
    return Array.from(map.values())
      .map((d) => ({
        ...d,
        topicCount: new Set(d.cards.map((c) => c.topicGroup)).size,
      }))
      .filter((d) => {
        if (subjectTab !== "All" && d.subjectTab !== subjectTab) return false;
        if (!q) return true;
        return (
          d.chapter.toLowerCase().includes(q) ||
          d.subject.toLowerCase().includes(q) ||
          d.cards.some(
            (c) =>
              c.title.toLowerCase().includes(q) ||
              c.topicGroup.toLowerCase().includes(q)
          )
        );
      });
  }, [cards, subjectTab, searchQuery]);

  const chapterCards = useMemo(() => {
    if (!selectedChapter) return [];
    return cards.filter((c) => c.chapter === selectedChapter);
  }, [cards, selectedChapter]);

  const chapterCounts = useMemo(() => {
    return {
      all: chapterCards.length,
      revise: chapterCards.filter((c) => c.status === "revise").length,
      bookmarks: chapterCards.filter((c) => c.bookmarked).length,
      unseen: chapterCards.filter((c) => c.status === "unseen").length,
    };
  }, [chapterCards]);

  const filteredChapterCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return chapterCards.filter((c) => {
      if (filterTab === "revise" && c.status !== "revise") return false;
      if (filterTab === "bookmarks" && !c.bookmarked) return false;
      if (filterTab === "unseen" && c.status !== "unseen") return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.topicGroup.toLowerCase().includes(q)
      );
    });
  }, [chapterCards, filterTab, searchQuery]);

  const safeViewerIndex =
    filteredChapterCards.length > 0
      ? Math.min(viewerIndex, filteredChapterCards.length - 1)
      : 0;
  const activeCard = filteredChapterCards[safeViewerIndex] ?? null;

  // Keyboard navigation in viewer
  useEffect(() => {
    if (!isOpen || view !== "viewer") return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "ArrowRight") {
        setViewerIndex((prev) =>
          filteredChapterCards.length > 0
            ? Math.min(filteredChapterCards.length - 1, prev + 1)
            : 0
        );
      } else if (e.key === "ArrowLeft") {
        setViewerIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === "Escape") {
        setView("chapter");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, view, filteredChapterCards.length]);

  function clearPreviews() {
    for (const p of previewsRef.current) {
      URL.revokeObjectURL(p.url);
    }
    setPreviews([]);
  }

  async function addFiles(rawFiles: File[]) {
    if (rawFiles.length === 0) return;
    setGenerateError(null);
    const added: PagePreview[] = [];

    for (const file of rawFiles) {
      if (isImageFile(file)) {
        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          file,
          url: URL.createObjectURL(file),
        });
      } else if (file.name.toLowerCase().endsWith(".pdf")) {
        setGenerateStatus(`Rendering pages from ${file.name}...`);
        try {
          const imgs = await renderPdfPagesToImages(file);
          for (const img of imgs) {
            added.push({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              file: img,
              url: URL.createObjectURL(img),
            });
          }
        } catch {
          setGenerateError(`Could not read PDF "${file.name}". Try uploading clear photos instead.`);
        } finally {
          setGenerateStatus(null);
        }
      } else {
        // txt/md notes appended directly to text box
        try {
          const text = await file.text();
          if (text.trim()) {
            setNoteText((prev) => (prev.trim() ? `${prev.trim()}\n\n${text.trim()}` : text.trim()));
          }
        } catch {
          setGenerateError(`Unsupported file "${file.name}".`);
        }
      }
    }

    if (added.length > 0) {
      setPreviews((prev) => [...prev, ...added].slice(0, 10));
      haptic.tap();
    }
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = "";
    await addFiles(selected);
  }

  async function handlePaste(e: ClipboardEvent<HTMLFormElement>) {
    const items = Array.from(e.clipboardData?.items ?? []);
    const pasted: File[] = [];
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          const ext = file.type.split("/")[1] || "png";
          pasted.push(
            new File([file], `handwritten-note-${Date.now()}.${ext}`, {
              type: file.type,
            })
          );
        }
      }
    }
    if (pasted.length === 0) return;
    e.preventDefault();
    await addFiles(pasted);
  }

  async function handleGenerate(e: FormEvent) {
    e.preventDefault();
    if (isGenerating) return;
    if (previews.length === 0 && !noteText.trim()) {
      setGenerateError("Upload handwritten note photos/PDF or paste your notes first.");
      return;
    }

    setGenerateError(null);
    setIsGenerating(true);
    setGenerateStatus(
      previews.length > 0
        ? `Turning ${previews.length} handwritten ${previews.length === 1 ? "page" : "pages"} into visual flashcards...`
        : "Designing visual flashcards from your notes..."
    );

    try {
      const formData = new FormData();
      for (const p of previews) {
        formData.append("files", p.file);
      }
      if (noteSubject !== "Auto") formData.append("subject", noteSubject);
      if (noteChapter.trim()) formData.append("chapter", noteChapter.trim());
      if (noteText.trim()) formData.append("noteText", noteText.trim());
      formData.append("cardCount", afterMode === "auto" ? "auto" : cardCount);

      const res = await fetch("/api/flashcards/generate", {
        method: "POST",
        body: formData,
      });

      const data = (await res.json().catch(() => ({}))) as {
        cards?: VisualFlashcard[];
        chapter?: string;
        subject?: string;
        error?: string;
      };

      if (!res.ok || !data.cards || data.cards.length === 0) {
        throw new Error(data.error || "Could not generate visual flashcards.");
      }

      const newCards = data.cards;
      setCards((prev) => [...newCards, ...prev]);
      clearPreviews();
      setNoteText("");
      setNoteChapter("");
      setSelectedChapter(data.chapter || newCards[0].chapter);
      setFilterTab("all");
      setViewerIndex(0);
      setView("chapter");
      haptic.success();
    } catch (error) {
      haptic.error();
      setGenerateError(
        error instanceof Error ? error.message : "Generation failed."
      );
    } finally {
      setIsGenerating(false);
      setGenerateStatus(null);
    }
  }

  function updateCardStatus(cardId: string, status: VisualFlashcard["status"]) {
    setCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, status } : c))
    );
    if (status === "revise") haptic.error();
    else haptic.success();
  }

  function toggleBookmark(cardId: string) {
    setCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, bookmarked: !c.bookmarked } : c))
    );
    haptic.tap();
  }

  function deleteCard(cardId: string) {
    setCards((prev) => prev.filter((c) => c.id !== cardId));
    haptic.rigid();
    if (filteredChapterCards.length <= 1) {
      setView("decks");
      setSelectedChapter(null);
    } else if (safeViewerIndex >= filteredChapterCards.length - 1) {
      setViewerIndex(Math.max(0, safeViewerIndex - 1));
    }
  }

  async function handleSendToSm2(card: VisualFlashcard) {
    if (!onSaveToSm2) return;
    const summaryBack = [
      ...card.sections.map((s) => `${s.number}. ${s.title}: ${s.bullets.join(" ")}`),
      card.rememberBox ? `Remember: ${card.rememberBox.points.join(" • ")}` : "",
    ]
      .filter(Boolean)
      .join("\n")
      .replaceAll("*", "");

    await onSaveToSm2({
      topic: `${card.chapter} · ${card.title}`,
      front_question: `Recall the key concepts, formulas, and examples for "${card.title}" (${card.chapter}).`,
      back_answer: summaryBack,
    });
    setSm2SavedId(card.id);
    haptic.success();
    setTimeout(() => setSm2SavedId((cur) => (cur === card.id ? null : cur)), 2200);
  }

  function handleBack() {
    if (view === "viewer") {
      setView("chapter");
    } else if (view === "chapter" || view === "create") {
      setView("decks");
      setSearchQuery("");
    } else {
      onClose();
    }
  }

  return (
    <AnimatePresence>
      {isOpen ? (
        <motion.div
          key="visual-flashcard-studio"
          role="dialog"
          aria-modal="true"
          aria-label="Revision Flash Cards Studio"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center sm:p-4"
        >
          <motion.div
            initial={
              reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 10 }
            }
            animate={
              reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.985, y: 6 }
            }
            transition={{ duration: 0.22, ease: MOTION_EASE_OUT }}
            className="w-full h-full sm:h-[90dvh] sm:max-w-[920px] bg-white sm:rounded-3xl shadow-2xl border border-[#DFE5DA] flex flex-col overflow-hidden"
          >
            {/* FULL CARD VIEWER (Screenshots #3 & #4 style) */}
            {view === "viewer" && activeCard ? (
              <div className="flex flex-col h-full bg-[#F2F7EE]">
                {/* Dark top bar with segmented progress bar */}
                <div className="bg-[#4F6B49] text-white px-4 pt-3 pb-2.5 shrink-0">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold shrink-0">
                      <Layers className="h-3.5 w-3.5" />
                      {safeViewerIndex + 1}/{filteredChapterCards.length}
                    </span>

                    {/* Segmented progress bar */}
                    <div className="flex-1 flex items-center gap-1.5 min-w-0">
                      {filteredChapterCards.map((c, idx) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setViewerIndex(idx)}
                          aria-label={`Jump to card ${idx + 1}: ${c.title}`}
                          className={`h-1.5 flex-1 rounded-full cursor-pointer transition-colors ${
                            idx === safeViewerIndex
                              ? "bg-white"
                              : idx < safeViewerIndex
                                ? "bg-white/70"
                                : "bg-white/30"
                          }`}
                        />
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setView("chapter")}
                      aria-label="Close card viewer"
                      className="rounded-full p-1 hover:bg-white/15 cursor-pointer"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>

                  <p className="mt-1.5 text-xs text-white/90 truncate font-medium">
                    {activeCard.topicGroup} • {activeCard.title}
                  </p>
                </div>

                {/* Card canvas area */}
                <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 flex items-start justify-center relative">
                  <button
                    type="button"
                    aria-label="Previous card"
                    disabled={safeViewerIndex === 0}
                    onClick={() => setViewerIndex((prev) => Math.max(0, prev - 1))}
                    className="hidden sm:flex sticky top-1/2 -translate-y-1/2 mr-3 h-10 w-10 rounded-full bg-white border border-[#DFE5DA] shadow-sm items-center justify-center text-[#1B251A] disabled:opacity-30 cursor-pointer shrink-0 hover:bg-[#F5F9F2]"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>

                  <div className="w-full max-w-[560px]">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={activeCard.id}
                        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 14 }}
                        animate={reduceMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
                        exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -14 }}
                        transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                      >
                        <VisualFlashcardCanvas
                          card={activeCard}
                          className="printable-jugaad-sheet"
                        />
                      </motion.div>
                    </AnimatePresence>
                  </div>

                  <button
                    type="button"
                    aria-label="Next card"
                    disabled={safeViewerIndex >= filteredChapterCards.length - 1}
                    onClick={() =>
                      setViewerIndex((prev) =>
                        Math.min(filteredChapterCards.length - 1, prev + 1)
                      )
                    }
                    className="hidden sm:flex sticky top-1/2 -translate-y-1/2 ml-3 h-10 w-10 rounded-full bg-white border border-[#DFE5DA] shadow-sm items-center justify-center text-[#1B251A] disabled:opacity-30 cursor-pointer shrink-0 hover:bg-[#F5F9F2]"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </div>

                {/* Bottom Action Bar matching Screenshot #3 */}
                <div className="bg-white border-t border-[#EEF3E9] px-3 sm:px-5 py-3 flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 shrink-0 no-print">
                  <button
                    type="button"
                    onClick={() => updateCardStatus(activeCard.id, "revise")}
                    className={`cursor-pointer rounded-full px-4 sm:px-5 py-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 border transition-colors ${
                      activeCard.status === "revise"
                        ? "bg-[#FEF2F2] border-[#DC2626] text-[#B91C1C]"
                        : "bg-white border-[#DFE5DA] text-[#B91C1C] hover:bg-[#FEF2F2]"
                    }`}
                  >
                    Need Revision
                    <ThumbsDown className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => updateCardStatus(activeCard.id, "memorized")}
                    className={`cursor-pointer rounded-full px-4 sm:px-5 py-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 border transition-colors ${
                      activeCard.status === "memorized"
                        ? "bg-[#ECFDF5] border-[#059669] text-[#047857]"
                        : "bg-white border-[#DFE5DA] text-[#047857] hover:bg-[#ECFDF5]"
                    }`}
                  >
                    Memorize
                    <ThumbsUp className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    aria-label={activeCard.bookmarked ? "Remove bookmark" : "Bookmark card"}
                    onClick={() => toggleBookmark(activeCard.id)}
                    className={`cursor-pointer h-9 w-9 rounded-full border inline-flex items-center justify-center transition-colors ${
                      activeCard.bookmarked
                        ? "bg-[#E9F3E4] border-[#3F5A3C] text-[#3F5A3C]"
                        : "bg-white border-[#DFE5DA] text-[#667263] hover:bg-[#F2F7EE]"
                    }`}
                  >
                    <Bookmark
                      className="h-4 w-4"
                      fill={activeCard.bookmarked ? "currentColor" : "none"}
                    />
                  </button>

                  {onSaveToSm2 ? (
                    <button
                      type="button"
                      onClick={() => void handleSendToSm2(activeCard)}
                      className="cursor-pointer rounded-full px-3 py-2 text-xs font-semibold border border-[#D9E5D3] bg-[#E9F3E4] text-[#4D6943] hover:bg-[#E2EFDC] inline-flex items-center gap-1"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {sm2SavedId === activeCard.id ? "Saved!" : "SM-2"}
                    </button>
                  ) : null}

                  <button
                    type="button"
                    aria-label="Print flashcard"
                    title="Print / Save PDF"
                    onClick={() => window.print()}
                    className="cursor-pointer h-9 w-9 rounded-full border border-[#DFE5DA] bg-white text-[#667263] hover:bg-[#F2F7EE] inline-flex items-center justify-center"
                  >
                    <Printer className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    aria-label="Delete flashcard"
                    title="Delete card"
                    onClick={() => deleteCard(activeCard.id)}
                    className="cursor-pointer h-9 w-9 rounded-full border border-[#DFE5DA] bg-white text-[#667263] hover:text-[#B91C1C] hover:bg-[#FEF2F2] inline-flex items-center justify-center"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : (
              /* STANDARD HEADER FOR DECKS / CHAPTER / CREATE */
              <>
                <header className="px-4 py-3 border-b border-[#EEF3E9] flex items-center justify-between gap-2 shrink-0 bg-white">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      aria-label="Back"
                      onClick={handleBack}
                      className="h-9 w-9 rounded-full border border-[#DFE5DA] bg-white hover:bg-[#F5F9F2] flex items-center justify-center text-[#1B251A] cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </button>

                    <div className="min-w-0">
                      <h2 className="font-display font-bold text-[15px] text-[#1B251A] truncate">
                        {view === "decks"
                          ? "Revision Flash Cards"
                          : view === "create"
                            ? "Make Flashcards from Notes"
                            : selectedChapter || "Chapter"}
                      </h2>
                      {view === "chapter" ? (
                        <p className="text-xs text-[#667263]">
                          {new Set(chapterCards.map((c) => c.topicGroup)).size} Topics •{" "}
                          {chapterCards.length} Flash Cards available
                        </p>
                      ) : view === "create" ? (
                        <p className="text-xs text-[#667263]">
                          Upload handwritten pages → get visual revision cards
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {view !== "create" ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setView("create")}
                          className="cursor-pointer rounded-full bg-[#4D6943] hover:bg-[#405A37] text-white px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Make from Notes</span>
                          <span className="sm:hidden">Create</span>
                        </button>

                        <button
                          type="button"
                          aria-label="Search flashcards"
                          onClick={() => setSearchOpen((prev) => !prev)}
                          className={`h-9 w-9 rounded-full border flex items-center justify-center cursor-pointer ${
                            searchOpen
                              ? "border-[#4D6943] bg-[#E9F3E4] text-[#4D6943]"
                              : "border-[#DFE5DA] bg-white text-[#1B251A] hover:bg-[#F5F9F2]"
                          }`}
                        >
                          <Search className="h-4 w-4" />
                        </button>
                      </>
                    ) : null}

                    <button
                      type="button"
                      aria-label="Close studio"
                      onClick={onClose}
                      className="h-9 w-9 rounded-full border border-[#DFE5DA] bg-white hover:bg-[#F5F9F2] flex items-center justify-center text-[#667263] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </header>

                {searchOpen && view !== "create" ? (
                  <div className="px-4 py-2 border-b border-[#EEF3E9] bg-[#F5F9F2]">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search chapters, topics, or cards..."
                      className="brutal-input w-full px-3 py-1.5 text-xs"
                    />
                  </div>
                ) : null}

                {/* VIEW 1: DECKS GRID (Screenshot #1) */}
                {view === "decks" ? (
                  <div className="flex-1 flex flex-col min-h-0">
                    {/* Subject Tabs */}
                    <div className="flex items-center border-b border-[#EEF3E9] px-2 bg-white shrink-0">
                      {(["All", "Phy", "Chem", "Math", "Other"] as const).map((tab) => {
                        const active = subjectTab === tab;
                        return (
                          <button
                            key={tab}
                            type="button"
                            onClick={() => setSubjectTab(tab)}
                            className={`flex-1 py-2.5 text-sm font-semibold relative cursor-pointer transition-colors ${
                              active ? "text-[#4D6943]" : "text-[#667263] hover:text-[#1B251A]"
                            }`}
                          >
                            {tab}
                            {active ? (
                              <span className="absolute bottom-0 inset-x-3 h-[2.5px] rounded-full bg-[#4D6943]" />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>

                    {/* Stacked Decks Grid */}
                    <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-white">
                      {decks.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4">
                          <div className="h-14 w-14 rounded-2xl bg-[#E9F3E4] text-[#4D6943] flex items-center justify-center mb-3">
                            <Sparkles className="h-7 w-7" />
                          </div>
                          <h3 className="font-display font-bold text-base text-[#1B251A]">
                            No flashcards here yet
                          </h3>
                          <p className="text-xs text-[#667263] max-w-sm mt-1 mb-4">
                            Upload photos of your handwritten notes and we&apos;ll turn them into clean, pastel-styled revision flashcards.
                          </p>
                          <button
                            type="button"
                            onClick={() => setView("create")}
                            className="brutal-btn cursor-pointer bg-[#4D6943] text-white border-[#4D6943] px-5 py-2 text-xs inline-flex items-center gap-1.5"
                          >
                            <Plus className="h-4 w-4" />
                            Make from Handwritten Notes
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 sm:gap-5">
                          {decks.map((deck) => {
                            const theme = COLOR_THEMES[deck.accentColor] ?? COLOR_THEMES.blue;
                            return (
                              <div key={deck.chapter} className="relative">
                                {/* Top Pill Badge */}
                                <span
                                  className={`absolute -top-1.5 left-6 z-10 px-2 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase ${
                                    deck.isSample
                                      ? "bg-[#DCFCE7] text-[#15803D]"
                                      : "bg-[#E9F3E4] text-[#4D6943]"
                                  }`}
                                >
                                  {deck.isSample ? "SAMPLE" : "MADE"}
                                </span>

                                <StackedCardFrame
                                  color={deck.accentColor}
                                  onClick={() => {
                                    setSelectedChapter(deck.chapter);
                                    setFilterTab("all");
                                    setView("chapter");
                                    haptic.tap();
                                  }}
                                >
                                  <div className="relative p-3.5 h-[146px] flex flex-col justify-between overflow-hidden">
                                    <div>
                                      <h3 className="font-display font-bold text-[15px] text-[#1B251A] leading-snug line-clamp-2">
                                        {deck.chapter}
                                      </h3>
                                      <p className="text-xs text-[#667263] mt-1">
                                        {deck.topicCount}{" "}
                                        {deck.topicCount === 1 ? "Topic" : "Topics"}
                                      </p>
                                    </div>

                                    {/* Faint corner watermark doodle */}
                                    <div
                                      className="absolute -right-2 -bottom-2 text-[62px] font-bold leading-none select-none pointer-events-none opacity-65"
                                      style={{ color: theme.watermark }}
                                    >
                                      {deck.subjectTab === "Phy"
                                        ? "Φ"
                                        : deck.subjectTab === "Chem"
                                          ? "⌬"
                                          : deck.subjectTab === "Math"
                                            ? "f(x)"
                                            : "★"}
                                    </div>

                                    <div className="relative z-10 flex items-center gap-1 text-xs font-semibold text-[#667263]">
                                      <Layers className="h-3.5 w-3.5" />
                                      <span>{deck.cards.length}</span>
                                    </div>
                                  </div>
                                </StackedCardFrame>
                              </div>
                            );
                          })}

                          {/* Quick "+ New Deck from Notes" Slot */}
                          <button
                            type="button"
                            onClick={() => setView("create")}
                            className="h-[160px] rounded-2xl border-2 border-dashed border-[#D5DED2] bg-[#F5F9F2] hover:bg-[#E9F3E4]/40 hover:border-[#4D6943]/40 transition-colors flex flex-col items-center justify-center gap-1.5 text-[#4D6943] cursor-pointer p-3"
                          >
                            <div className="h-9 w-9 rounded-full bg-[#E9F3E4] flex items-center justify-center">
                              <Plus className="h-5 w-5" />
                            </div>
                            <span className="text-xs font-bold text-center">
                              Make from Notes
                            </span>
                            <span className="text-[10px] text-[#667263] text-center">
                              Photo · PDF · Text
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}

                {/* VIEW 2: CHAPTER TOPICS GRID (Screenshot #2) */}
                {view === "chapter" ? (
                  <div className="flex-1 overflow-y-auto bg-white">
                    {/* 4 Filter Stat Pills */}
                    <div className="px-4 py-3.5 grid grid-cols-4 gap-2 sm:gap-3 border-b border-[#EEF3E9]">
                      {(
                        [
                          {
                            id: "all" as const,
                            label: "All Cards",
                            count: chapterCounts.all,
                            icon: List,
                            color: "text-[#4D6943]",
                          },
                          {
                            id: "revise" as const,
                            label: "Revise",
                            count: chapterCounts.revise,
                            icon: History,
                            color: "text-[#DC2626]",
                          },
                          {
                            id: "bookmarks" as const,
                            label: "Bookmarks",
                            count: chapterCounts.bookmarks,
                            icon: Bookmark,
                            color: "text-[#3F5A3C]",
                          },
                          {
                            id: "unseen" as const,
                            label: "Not Seen",
                            count: chapterCounts.unseen,
                            icon: EyeOff,
                            color: "text-[#CA8A04]",
                          },
                        ] as const
                      ).map((item) => {
                        const Icon = item.icon;
                        const active = filterTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setFilterTab(item.id)}
                            className={`cursor-pointer rounded-2xl border p-2.5 sm:p-3 flex flex-col items-center justify-center text-center transition-all ${
                              active
                                ? "border-[#4D6943] bg-[#F2F7EE] shadow-sm"
                                : "border-[#EEF3E9] bg-white hover:bg-[#F5F9F2]"
                            }`}
                          >
                            <Icon className={`h-5 w-5 mb-1 ${item.color}`} />
                            <span className="text-[11px] sm:text-xs font-semibold text-[#1B251A] leading-tight">
                              {item.label}
                            </span>
                            <span className="text-[10px] sm:text-[11px] text-[#667263] mt-0.5">
                              {item.count} {item.count === 1 ? "Card" : "Cards"}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* All Topics Preview Grid */}
                    <div className="p-4 sm:p-5">
                      <h3 className="font-display font-bold text-sm text-[#1B251A] mb-3">
                        All Topics
                      </h3>

                      {filteredChapterCards.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-[#DAE2D7] bg-[#F5F9F2] p-8 text-center text-xs text-[#667263]">
                          No flashcards match the current filter.
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 sm:gap-5">
                          {filteredChapterCards.map((card, idx) => (
                            <StackedCardFrame
                              key={card.id}
                              color={card.accentColor}
                              onClick={() => {
                                setViewerIndex(idx);
                                setView("viewer");
                                haptic.tap();
                              }}
                            >
                              <div className="p-2 flex flex-col">
                                <div className="rounded-xl border border-[#EEF3E9] overflow-hidden bg-white">
                                  <VisualFlashcardCanvas card={card} compact />
                                </div>
                                <div className="pt-2 px-1 pb-1">
                                  <p className="font-display font-bold text-[13px] text-[#1B251A] leading-snug line-clamp-2">
                                    {card.topicGroup}
                                  </p>
                                  <div className="mt-1 flex items-center justify-between text-[11px] text-[#667263]">
                                    <span className="inline-flex items-center gap-1">
                                      <Layers className="h-3 w-3" />
                                      {card.sections.length} pts
                                    </span>
                                    {card.status === "memorized" ? (
                                      <span className="text-[#059669] font-semibold">
                                        Memorized
                                      </span>
                                    ) : card.status === "revise" ? (
                                      <span className="text-[#DC2626] font-semibold">
                                        Revise
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                              </div>
                            </StackedCardFrame>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}

                {/* VIEW 3: CREATE FROM HANDWRITTEN NOTES (matching reference layout in BrutalStudy palette) */}
                {view === "create" ? (
                  <form
                    onSubmit={(e) => void handleGenerate(e)}
                    onPaste={(e) => void handlePaste(e)}
                    className="flex-1 overflow-y-auto bg-[#F5F9F2] flex flex-col"
                  >
                    {/* Top underline tabs: Upload a file | Paste text */}
                    <div className="flex items-center gap-6 px-5 border-b border-[#DFE5DA] bg-white shrink-0">
                      <button
                        type="button"
                        onClick={() => setInputMode("file")}
                        className={`relative py-3 text-sm font-semibold cursor-pointer transition-colors ${
                          inputMode === "file"
                            ? "text-[#4D6943]"
                            : "text-[#667263] hover:text-[#1B251A]"
                        }`}
                      >
                        Upload a file
                        {inputMode === "file" ? (
                          <span className="absolute bottom-0 inset-x-0 h-[2.5px] rounded-full bg-[#4D6943]" />
                        ) : null}
                      </button>
                      <button
                        type="button"
                        onClick={() => setInputMode("text")}
                        className={`relative py-3 text-sm font-semibold cursor-pointer transition-colors ${
                          inputMode === "text"
                            ? "text-[#4D6943]"
                            : "text-[#667263] hover:text-[#1B251A]"
                        }`}
                      >
                        Paste text
                        {inputMode === "text" ? (
                          <span className="absolute bottom-0 inset-x-0 h-[2.5px] rounded-full bg-[#4D6943]" />
                        ) : null}
                      </button>
                    </div>

                    <div className="p-5 space-y-5 flex-1">
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        accept="image/*,.png,.jpg,.jpeg,.webp,.heic,.pdf,.txt,.md"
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

                      {inputMode === "file" ? (
                        <div className="space-y-3">
                          <div
                            onDragOver={(e) => {
                              e.preventDefault();
                              setIsDragging(true);
                            }}
                            onDragLeave={() => setIsDragging(false)}
                            onDrop={(e) => {
                              e.preventDefault();
                              setIsDragging(false);
                              const dropped = Array.from(e.dataTransfer.files ?? []);
                              void addFiles(dropped);
                            }}
                            className={`rounded-2xl border-2 border-dashed px-6 py-9 text-center transition-colors ${
                              isDragging
                                ? "border-[#4D6943] bg-[#E9F3E4]/50"
                                : "border-[#D3DCD1] bg-white hover:border-[#7E9775]"
                            }`}
                          >
                            <Upload
                              className="h-6 w-6 mx-auto text-[#4D6943] mb-3"
                              strokeWidth={1.8}
                            />
                            <p className="text-sm font-semibold text-[#1B251A]">
                              Drop files here or{" "}
                              <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                disabled={isGenerating}
                                className="underline underline-offset-2 text-[#4D6943] hover:text-[#405A37] cursor-pointer"
                              >
                                browse
                              </button>
                            </p>
                            <p className="text-xs text-[#667263] mt-1.5">
                              PDF, photos of handwritten notes, .txt or .md · up to 15MB
                            </p>
                            <button
                              type="button"
                              onClick={() => cameraInputRef.current?.click()}
                              disabled={isGenerating}
                              className="mt-3 rounded-full border border-[#DFE5DA] bg-[#F5F9F2] hover:bg-[#E9F3E4] text-[#4D6943] px-3.5 py-1 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Camera className="h-3.5 w-3.5" />
                              Take photo
                            </button>
                          </div>

                          {previews.length > 0 ? (
                            <div className="flex items-center gap-2 overflow-x-auto pb-1">
                              {previews.map((p, idx) => (
                                <div
                                  key={p.id}
                                  className="relative shrink-0 w-20 h-24 rounded-xl border border-[#DFE5DA] overflow-hidden bg-white"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={p.url}
                                    alt={`Page ${idx + 1}`}
                                    className="w-full h-full object-cover"
                                  />
                                  <button
                                    type="button"
                                    aria-label={`Remove page ${idx + 1}`}
                                    onClick={() => {
                                      URL.revokeObjectURL(p.url);
                                      setPreviews((prev) =>
                                        prev.filter((item) => item.id !== p.id)
                                      );
                                    }}
                                    className="absolute top-1 right-1 h-5 w-5 rounded-full bg-[#1B251A]/80 text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                  <span className="absolute bottom-1 left-1 rounded bg-[#1B251A]/80 text-white font-mono text-[9px] px-1">
                                    p{idx + 1}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-[#1B251A]">
                              Paste your notes
                            </span>
                            <span className="font-mono text-[10px] text-[#667263]">
                              {noteText.length} chars
                            </span>
                          </div>
                          <textarea
                            id="flashcard-note-text"
                            rows={7}
                            value={noteText}
                            onChange={(e) => setNoteText(e.target.value)}
                            placeholder="Paste rough lecture notes, formulas, definitions, or bullet points..."
                            className="brutal-input w-full px-3.5 py-3 text-sm leading-relaxed resize-y"
                          />
                        </div>
                      )}

                      {/* Subject & Title (optional) 2-column row */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block text-xs font-semibold text-[#1B251A] mb-1.5">
                            Subject
                          </label>
                          <select
                            value={noteSubject}
                            onChange={(e) => setNoteSubject(e.target.value)}
                            className="brutal-input w-full px-3 py-2.5 text-sm font-medium text-[#1B251A]"
                          >
                            <option value="Auto">Work it out from my notes</option>
                            <option value="Phy">Physics (Phy)</option>
                            <option value="Chem">Chemistry (Chem)</option>
                            <option value="Math">Mathematics (Math)</option>
                            <option value="Bio">Biology (Bio)</option>
                            <option value="CS">Computer Science (CS)</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-[#1B251A] mb-1.5">
                            Title{" "}
                            <span className="font-normal text-[#667263]">
                              (optional)
                            </span>
                          </label>
                          <input
                            type="text"
                            value={noteChapter}
                            onChange={(e) => setNoteChapter(e.target.value)}
                            placeholder="e.g. Lecture 12: Electrostatics"
                            className="brutal-input w-full px-3 py-2.5 text-sm text-[#1B251A]"
                          />
                        </div>
                      </div>

                      {/* Radio option cards */}
                      <div className="space-y-2.5">
                        <span className="block text-xs font-semibold text-[#1B251A]">
                          After the notes are read
                        </span>

                        <div className="space-y-2.5">
                          <button
                            type="button"
                            onClick={() => setAfterMode("customize")}
                            className={`w-full text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
                              afterMode === "customize"
                                ? "border-[#4D6943] bg-[#E9F3E4]/50"
                                : "border-[#DFE5DA] bg-white hover:bg-[#F5F9F2]"
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <span
                                className={`mt-0.5 h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                  afterMode === "customize"
                                    ? "border-[#4D6943]"
                                    : "border-[#ACB4B2]"
                                }`}
                              >
                                {afterMode === "customize" ? (
                                  <span className="h-2 w-2 rounded-full bg-[#4D6943]" />
                                ) : null}
                              </span>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-semibold text-[#1B251A]">
                                  Choose how many flashcards to make
                                </p>
                                <p className="text-xs text-[#667263] mt-0.5">
                                  Pick an exact card count before generating your handwritten deck.
                                </p>

                                {afterMode === "customize" ? (
                                  <div
                                    className="mt-3 flex flex-wrap items-center gap-1.5"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {(
                                      [
                                        { id: "auto", label: "Auto" },
                                        { id: "2", label: "2 Cards" },
                                        { id: "4", label: "4 Cards" },
                                        { id: "6", label: "6 Cards" },
                                      ] as const
                                    ).map((opt) => (
                                      <span
                                        key={opt.id}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => setCardCount(opt.id)}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter" || e.key === " ")
                                            setCardCount(opt.id);
                                        }}
                                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold border cursor-pointer transition-colors ${
                                          cardCount === opt.id
                                            ? "bg-[#4D6943] text-white border-[#4D6943]"
                                            : "bg-white text-[#1B251A] border-[#DFE5DA] hover:border-[#4D6943]/40"
                                        }`}
                                      >
                                        {opt.label}
                                      </span>
                                    ))}
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => setAfterMode("auto")}
                            className={`w-full text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
                              afterMode === "auto"
                                ? "border-[#4D6943] bg-[#E9F3E4]/50"
                                : "border-[#DFE5DA] bg-white hover:bg-[#F5F9F2]"
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <span
                                className={`mt-0.5 h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                  afterMode === "auto"
                                    ? "border-[#4D6943]"
                                    : "border-[#ACB4B2]"
                                }`}
                              >
                                {afterMode === "auto" ? (
                                  <span className="h-2 w-2 rounded-full bg-[#4D6943]" />
                                ) : null}
                              </span>
                              <div>
                                <p className="text-sm font-semibold text-[#1B251A]">
                                  Make the flashcards straight away
                                </p>
                                <p className="text-xs text-[#667263] mt-0.5">
                                  Auto-detect the best number of pastel visual cards from your notes.
                                </p>
                              </div>
                            </div>
                          </button>
                        </div>
                      </div>

                      {generateError ? (
                        <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#B91C1C]">
                          {generateError}
                        </div>
                      ) : null}

                      {generateStatus ? (
                        <div className="rounded-xl border border-[#D3E0CE] bg-[#E9F3E4] px-3 py-2 text-xs font-semibold text-[#4D6943] flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          {generateStatus}
                        </div>
                      ) : null}
                    </div>

                    {/* Bottom Right Pill CTA (no Public toggle) */}
                    <div className="px-5 py-3.5 border-t border-[#DFE5DA] bg-white flex items-center justify-end gap-2 shrink-0">
                      <button
                        type="submit"
                        disabled={
                          isGenerating || (previews.length === 0 && !noteText.trim())
                        }
                        className="cursor-pointer rounded-full bg-[#4D6943] hover:bg-[#405A37] text-white px-6 py-2.5 text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-45"
                      >
                        {isGenerating ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : null}
                        {isGenerating ? "Creating flashcards..." : "Create flashcards"}
                      </button>
                    </div>
                  </form>
                ) : null}
              </>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
