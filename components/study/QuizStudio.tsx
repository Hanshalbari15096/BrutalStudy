"use client";

import {
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  RotateCcw,
  Sparkles,
  Trophy,
  Upload,
  X,
  XCircle,
} from "lucide-react";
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

interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

interface GeneratedQuiz {
  id: string;
  title: string;
  subject: string;
  difficulty: string;
  questions: QuizQuestion[];
  createdAt: string;
}

interface QuizStudioProps {
  isOpen: boolean;
  onClose: () => void;
}

interface PagePreview {
  id: string;
  file: File;
  url: string;
}

const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif"];

function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  const lower = file.name.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function QuizStudio({ isOpen, onClose }: QuizStudioProps) {
  const reduceMotion = useReducedMotion();

  const [subject, setSubject] = useState("Auto");
  const [topic, setTopic] = useState("");
  const [noteText, setNoteText] = useState("");
  const [inputMode, setInputMode] = useState<"file" | "text">("file");
  const [afterMode, setAfterMode] = useState<"customize" | "auto">("customize");
  const [isDragging, setIsDragging] = useState(false);
  const [questionCount, setQuestionCount] = useState<5 | 8 | 10>(5);
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [previews, setPreviews] = useState<PagePreview[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [quiz, setQuiz] = useState<GeneratedQuiz | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [showResults, setShowResults] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const previewsRef = useRef<PagePreview[]>([]);

  useEffect(() => {
    previewsRef.current = previews;
  }, [previews]);

  useEffect(() => {
    return () => {
      for (const p of previewsRef.current) URL.revokeObjectURL(p.url);
    };
  }, []);

  function clearPreviews() {
    for (const p of previewsRef.current) URL.revokeObjectURL(p.url);
    setPreviews([]);
  }

  async function addFiles(files: File[]) {
    const added: PagePreview[] = [];
    for (const file of files) {
      if (isImageFile(file)) {
        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          file,
          url: URL.createObjectURL(file),
        });
      } else if (file.name.toLowerCase().endsWith(".pdf")) {
        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          file,
          url: "",
        });
      } else {
        try {
          const text = await file.text();
          if (text.trim()) {
            setNoteText((prev) => (prev.trim() ? `${prev.trim()}\n\n${text.trim()}` : text.trim()));
          }
        } catch {
          setErrorMsg(`Could not read "${file.name}".`);
        }
      }
    }
    if (added.length > 0) {
      setPreviews((prev) => [...prev, ...added].slice(0, 8));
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
          pasted.push(
            new File([file], `quiz-note-${Date.now()}.png`, { type: file.type })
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
    if (!topic.trim() && !noteText.trim() && previews.length === 0) {
      setErrorMsg("Enter a topic, paste notes, or attach note photos first.");
      return;
    }

    setErrorMsg(null);
    setIsGenerating(true);

    try {
      const fd = new FormData();
      fd.append("subject", subject === "Auto" ? "General" : subject);
      fd.append("topic", topic.trim());
      fd.append("noteText", noteText.trim());
      fd.append("questionCount", String(afterMode === "auto" ? 5 : questionCount));
      fd.append("difficulty", afterMode === "auto" ? "medium" : difficulty);
      for (const p of previews) {
        fd.append("files", p.file);
      }

      const res = await fetch("/api/quiz/generate", {
        method: "POST",
        body: fd,
      });
      const data = (await res.json().catch(() => ({}))) as {
        quiz?: GeneratedQuiz;
        error?: string;
      };
      if (!res.ok || !data.quiz) {
        throw new Error(data.error || "Could not generate quiz.");
      }

      setQuiz(data.quiz);
      setCurrentIdx(0);
      setAnswers({});
      setShowResults(false);
      clearPreviews();
      haptic.success();
    } catch (err) {
      haptic.error();
      setErrorMsg(err instanceof Error ? err.message : "Failed to generate quiz.");
    } finally {
      setIsGenerating(false);
    }
  }

  const currentQuestion = quiz?.questions[currentIdx] ?? null;
  const selectedOption = currentQuestion ? answers[currentQuestion.id] : undefined;
  const hasAnswered = selectedOption !== undefined;

  const score = quiz
    ? quiz.questions.reduce(
        (acc, q) => acc + (answers[q.id] === q.correctIndex ? 1 : 0),
        0
      )
    : 0;
  const percent =
    quiz && quiz.questions.length > 0
      ? Math.round((score / quiz.questions.length) * 100)
      : 0;

  function handleSelectOption(optIdx: number) {
    if (!currentQuestion || hasAnswered) return;
    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: optIdx }));
    if (optIdx === currentQuestion.correctIndex) haptic.success();
    else haptic.error();
  }

  function handleNext() {
    if (!quiz) return;
    if (currentIdx >= quiz.questions.length - 1) {
      setShowResults(true);
      haptic.success();
    } else {
      setCurrentIdx((prev) => prev + 1);
    }
  }

  function handleRetry() {
    setAnswers({});
    setCurrentIdx(0);
    setShowResults(false);
    haptic.tap();
  }

  function handleNewQuiz() {
    setQuiz(null);
    setAnswers({});
    setCurrentIdx(0);
    setShowResults(false);
    setErrorMsg(null);
  }

  return (
    <AnimatePresence>
      {isOpen ? (
        <motion.div
          key="quiz-studio-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Quiz Studio"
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
            className="w-full h-full sm:h-auto sm:max-h-[88dvh] sm:max-w-[700px] bg-white sm:rounded-3xl shadow-2xl border border-[#E6E2EC] flex flex-col overflow-hidden"
          >
            {/* Header */}
            <header className="px-4 py-3 border-b border-[#EFEBF4] flex items-center justify-between gap-2 shrink-0 bg-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-xl bg-[#F2E5F6] text-[#4B2354] flex items-center justify-center shrink-0">
                  <ClipboardCheck className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-[15px] text-[#141216] truncate">
                    {quiz ? quiz.title : "Quiz Maker"}
                  </h2>
                  <p className="text-xs text-[#6B6671] truncate">
                    {quiz
                      ? `${quiz.subject} • ${quiz.difficulty} • ${quiz.questions.length} Questions`
                      : "Generate instant MCQ quizzes from a topic, notes, or photos"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {quiz ? (
                  <button
                    type="button"
                    onClick={handleNewQuiz}
                    className="rounded-full border border-[#E6E2EC] bg-white hover:bg-[#FAF9FB] px-3 py-1.5 text-xs font-semibold text-[#4B2354] cursor-pointer"
                  >
                    New Quiz
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label="Close quiz studio"
                  onClick={onClose}
                  className="h-9 w-9 rounded-full border border-[#E6E2EC] bg-white hover:bg-[#FAF9FB] flex items-center justify-center text-[#6B6671] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </header>

            {/* VIEW 1: SETUP (matching reference layout in BrutalStudy palette) */}
            {!quiz ? (
              <form
                onSubmit={(e) => void handleGenerate(e)}
                onPaste={(e) => void handlePaste(e)}
                className="flex-1 overflow-y-auto bg-[#FAF9FB] flex flex-col"
              >
                {/* Top underline tabs: Upload a file | Paste text */}
                <div className="flex items-center gap-6 px-5 border-b border-[#E6E2EC] bg-white shrink-0">
                  <button
                    type="button"
                    onClick={() => setInputMode("file")}
                    className={`relative py-3 text-sm font-semibold cursor-pointer transition-colors ${
                      inputMode === "file"
                        ? "text-[#4B2354]"
                        : "text-[#6B6671] hover:text-[#141216]"
                    }`}
                  >
                    Upload a file
                    {inputMode === "file" ? (
                      <span className="absolute bottom-0 inset-x-0 h-[2.5px] rounded-full bg-[#4B2354]" />
                    ) : null}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode("text")}
                    className={`relative py-3 text-sm font-semibold cursor-pointer transition-colors ${
                      inputMode === "text"
                        ? "text-[#4B2354]"
                        : "text-[#6B6671] hover:text-[#141216]"
                    }`}
                  >
                    Paste text
                    {inputMode === "text" ? (
                      <span className="absolute bottom-0 inset-x-0 h-[2.5px] rounded-full bg-[#4B2354]" />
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
                            ? "border-[#4B2354] bg-[#F2E5F6]/50"
                            : "border-[#D5CEE0] bg-white hover:border-[#9B6EA8]"
                        }`}
                      >
                        <Upload
                          className="h-6 w-6 mx-auto text-[#4B2354] mb-3"
                          strokeWidth={1.8}
                        />
                        <p className="text-sm font-semibold text-[#141216]">
                          Drop files here or{" "}
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="underline underline-offset-2 text-[#4B2354] hover:text-[#5C2D67] cursor-pointer"
                          >
                            browse
                          </button>
                        </p>
                        <p className="text-xs text-[#6B6671] mt-1.5">
                          PDF, photos of handwritten notes, .txt or .md · up to 15MB
                        </p>
                        <button
                          type="button"
                          onClick={() => cameraInputRef.current?.click()}
                          className="mt-3 rounded-full border border-[#E6E2EC] bg-[#FAF9FB] hover:bg-[#F2E5F6] text-[#4B2354] px-3.5 py-1 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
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
                              className="relative shrink-0 w-16 h-20 rounded-xl border border-[#E6E2EC] overflow-hidden bg-white flex items-center justify-center text-[10px] font-mono text-[#6B6671]"
                            >
                              {p.url ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={p.url}
                                  alt={`Note ${idx + 1}`}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="px-1 text-center truncate">
                                  {p.file.name}
                                </span>
                              )}
                              <button
                                type="button"
                                aria-label="Remove file"
                                onClick={() => {
                                  if (p.url) URL.revokeObjectURL(p.url);
                                  setPreviews((prev) =>
                                    prev.filter((item) => item.id !== p.id)
                                  );
                                }}
                                className="absolute top-1 right-1 h-4.5 w-4.5 rounded-full bg-[#141216]/80 text-white flex items-center justify-center cursor-pointer"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#141216]">
                          Paste your notes
                        </span>
                        <span className="font-mono text-[10px] text-[#6B6671]">
                          {noteText.length} chars
                        </span>
                      </div>
                      <textarea
                        rows={7}
                        value={noteText}
                        onChange={(e) => setNoteText(e.target.value)}
                        placeholder="Paste your lecture notes, definitions, formulas, or study text here..."
                        className="brutal-input w-full px-3.5 py-3 text-sm leading-relaxed resize-y"
                      />
                    </div>
                  )}

                  {/* Subject & Title (optional) 2-column row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#141216] mb-1.5">
                        Subject
                      </label>
                      <select
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        className="brutal-input w-full px-3 py-2.5 text-sm font-medium text-[#141216]"
                      >
                        <option value="Auto">Work it out from my notes</option>
                        <option value="Phy">Physics (Phy)</option>
                        <option value="Chem">Chemistry (Chem)</option>
                        <option value="Math">Mathematics (Math)</option>
                        <option value="Bio">Biology (Bio)</option>
                        <option value="CS">Computer Science (CS)</option>
                        <option value="General">Other</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#141216] mb-1.5">
                        Title{" "}
                        <span className="font-normal text-[#6B6671]">
                          (optional)
                        </span>
                      </label>
                      <input
                        type="text"
                        value={topic}
                        onChange={(e) => setTopic(e.target.value)}
                        placeholder="e.g. Lecture 12: Electrostatics"
                        className="brutal-input w-full px-3 py-2.5 text-sm text-[#141216]"
                      />
                    </div>
                  </div>

                  {/* Radio option cards */}
                  <div className="space-y-2.5">
                    <span className="block text-xs font-semibold text-[#141216]">
                      After the notes are read
                    </span>

                    <div className="space-y-2.5">
                      <button
                        type="button"
                        onClick={() => setAfterMode("customize")}
                        className={`w-full text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
                          afterMode === "customize"
                            ? "border-[#4B2354] bg-[#F2E5F6]/50"
                            : "border-[#E6E2EC] bg-white hover:bg-[#FAF9FB]"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className={`mt-0.5 h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                              afterMode === "customize"
                                ? "border-[#4B2354]"
                                : "border-[#B5AFC0]"
                            }`}
                          >
                            {afterMode === "customize" ? (
                              <span className="h-2 w-2 rounded-full bg-[#4B2354]" />
                            ) : null}
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-[#141216]">
                              Customize questions &amp; difficulty
                            </p>
                            <p className="text-xs text-[#6B6671] mt-0.5">
                              Choose question count and difficulty level before generating the quiz.
                            </p>

                            {afterMode === "customize" ? (
                              <div
                                className="mt-3 flex flex-wrap items-center gap-3"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="flex items-center gap-1">
                                  {([5, 8, 10] as const).map((cnt) => (
                                    <span
                                      key={cnt}
                                      role="button"
                                      tabIndex={0}
                                      onClick={() => setQuestionCount(cnt)}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter" || e.key === " ")
                                          setQuestionCount(cnt);
                                      }}
                                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold border cursor-pointer transition-colors ${
                                        questionCount === cnt
                                          ? "bg-[#4B2354] text-white border-[#4B2354]"
                                          : "bg-white text-[#141216] border-[#E6E2EC] hover:border-[#4B2354]/40"
                                      }`}
                                    >
                                      {cnt} Qs
                                    </span>
                                  ))}
                                </div>
                                <div className="flex items-center gap-1">
                                  {(["easy", "medium", "hard"] as const).map(
                                    (lvl) => (
                                      <span
                                        key={lvl}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => setDifficulty(lvl)}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter" || e.key === " ")
                                            setDifficulty(lvl);
                                        }}
                                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize border cursor-pointer transition-colors ${
                                          difficulty === lvl
                                            ? "bg-[#4B2354] text-white border-[#4B2354]"
                                            : "bg-white text-[#141216] border-[#E6E2EC] hover:border-[#4B2354]/40"
                                        }`}
                                      >
                                        {lvl}
                                      </span>
                                    )
                                  )}
                                </div>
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
                            ? "border-[#4B2354] bg-[#F2E5F6]/50"
                            : "border-[#E6E2EC] bg-white hover:bg-[#FAF9FB]"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className={`mt-0.5 h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                              afterMode === "auto"
                                ? "border-[#4B2354]"
                                : "border-[#B5AFC0]"
                            }`}
                          >
                            {afterMode === "auto" ? (
                              <span className="h-2 w-2 rounded-full bg-[#4B2354]" />
                            ) : null}
                          </span>
                          <div>
                            <p className="text-sm font-semibold text-[#141216]">
                              Make the quiz straight away
                            </p>
                            <p className="text-xs text-[#6B6671] mt-0.5">
                              Auto 5 questions, medium difficulty, instant MCQ quiz.
                            </p>
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>

                  {errorMsg ? (
                    <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#B91C1C]">
                      {errorMsg}
                    </div>
                  ) : null}
                </div>

                {/* Bottom Right Pill CTA (no Public toggle) */}
                <div className="px-5 py-3.5 border-t border-[#E6E2EC] bg-white flex items-center justify-end gap-2 shrink-0">
                  <button
                    type="submit"
                    disabled={
                      isGenerating ||
                      (!topic.trim() && !noteText.trim() && previews.length === 0)
                    }
                    className="cursor-pointer rounded-full bg-[#4B2354] hover:bg-[#5C2D67] text-white px-6 py-2.5 text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-45"
                  >
                    {isGenerating ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : null}
                    {isGenerating ? "Creating quiz..." : "Create quiz"}
                  </button>
                </div>
              </form>
            ) : showResults ? (
              /* VIEW 3: RESULTS SUMMARY */
              <div className="flex-1 overflow-y-auto p-5 bg-[#FAF9FB] space-y-4">
                <div className="rounded-2xl bg-white border border-[#E6E2EC] p-5 text-center space-y-2">
                  <div className="mx-auto h-12 w-12 rounded-2xl bg-[#F2E5F6] text-[#4B2354] flex items-center justify-center">
                    <Trophy className="h-6 w-6" />
                  </div>
                  <h3 className="font-display font-bold text-2xl text-[#141216]">
                    {score} / {quiz.questions.length}
                  </h3>
                  <span
                    className={`inline-block rounded-full px-3 py-0.5 text-xs font-bold ${
                      percent >= 75
                        ? "bg-[#DCFCE7] text-[#15803D]"
                        : percent >= 50
                          ? "bg-[#FEF3C7] text-[#B45309]"
                          : "bg-[#FEE2E2] text-[#B91C1C]"
                    }`}
                  >
                    {percent}% Accuracy
                  </span>

                  <div className="pt-2 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={handleRetry}
                      className="brutal-btn cursor-pointer bg-white px-4 py-2 text-xs inline-flex items-center gap-1.5 text-[#141216]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Retry Quiz
                    </button>
                    <button
                      type="button"
                      onClick={handleNewQuiz}
                      className="brutal-btn cursor-pointer bg-[#4B2354] text-white border-[#4B2354] px-4 py-2 text-xs inline-flex items-center gap-1.5"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      New Quiz
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {quiz.questions.map((q, idx) => {
                    const userAns = answers[q.id];
                    const isRight = userAns === q.correctIndex;
                    return (
                      <div
                        key={q.id}
                        className="rounded-xl bg-white border border-[#E6E2EC] p-3.5 space-y-1.5"
                      >
                        <div className="flex items-start gap-2">
                          {isRight ? (
                            <CheckCircle2 className="h-4 w-4 text-[#059669] shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="h-4 w-4 text-[#DC2626] shrink-0 mt-0.5" />
                          )}
                          <p className="text-xs font-semibold text-[#141216]">
                            {idx + 1}. {q.question}
                          </p>
                        </div>
                        <p className="pl-6 text-[11px] text-[#059669] font-medium">
                          Correct: {q.options[q.correctIndex]}
                        </p>
                        {!isRight && userAns !== undefined ? (
                          <p className="pl-6 text-[11px] text-[#DC2626]">
                            Your answer: {q.options[userAns]}
                          </p>
                        ) : null}
                        <p className="pl-6 text-[11px] text-[#6B6671] leading-relaxed">
                          {q.explanation}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : currentQuestion ? (
              /* VIEW 2: ACTIVE QUESTION */
              <div className="flex-1 overflow-y-auto p-5 bg-[#FAF9FB] space-y-4">
                {/* Progress */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[11px] text-[#6B6671]">
                    <span>
                      Question {currentIdx + 1} of {quiz.questions.length}
                    </span>
                    <span>Score: {score}</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#E6E2EC] overflow-hidden">
                    <div
                      className="h-full bg-[#4B2354] transition-all duration-200"
                      style={{
                        width: `${((currentIdx + 1) / quiz.questions.length) * 100}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="rounded-2xl bg-white border border-[#E6E2EC] p-4 sm:p-5 space-y-4">
                  <h3 className="font-display font-bold text-base text-[#141216] leading-snug">
                    {currentQuestion.question}
                  </h3>

                  <div className="space-y-2">
                    {currentQuestion.options.map((opt, oIdx) => {
                      const isPicked = selectedOption === oIdx;
                      const isCorrect = oIdx === currentQuestion.correctIndex;
                      let style =
                        "border-[#E6E2EC] bg-white text-[#141216] hover:border-[#4B2354]/40 hover:bg-[#FAF9FB]";
                      if (hasAnswered) {
                        if (isCorrect) {
                          style =
                            "border-[#059669] bg-[#ECFDF5] text-[#065F46]";
                        } else if (isPicked && !isCorrect) {
                          style =
                            "border-[#DC2626] bg-[#FEF2F2] text-[#991B1B]";
                        } else {
                          style = "border-[#EFEBF4] bg-[#FAF9FB] text-[#6B6671]";
                        }
                      }

                      return (
                        <button
                          key={oIdx}
                          type="button"
                          disabled={hasAnswered}
                          onClick={() => handleSelectOption(oIdx)}
                          className={`w-full text-left rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-medium flex items-center justify-between gap-2 transition-colors ${
                            hasAnswered ? "cursor-default" : "cursor-pointer"
                          } ${style}`}
                        >
                          <span>
                            <span className="font-mono font-bold mr-2 opacity-70">
                              {String.fromCharCode(65 + oIdx)}.
                            </span>
                            {opt}
                          </span>
                          {hasAnswered && isCorrect ? (
                            <CheckCircle2 className="h-4 w-4 text-[#059669] shrink-0" />
                          ) : hasAnswered && isPicked && !isCorrect ? (
                            <XCircle className="h-4 w-4 text-[#DC2626] shrink-0" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>

                  {hasAnswered ? (
                    <div className="rounded-xl bg-[#F2E5F6]/60 border border-[#DEC6E6] p-3 text-xs text-[#2E1434] leading-relaxed">
                      <strong className="font-semibold">Explanation:</strong>{" "}
                      {currentQuestion.explanation}
                    </div>
                  ) : null}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!hasAnswered}
                    onClick={handleNext}
                    className="brutal-btn cursor-pointer bg-[#4B2354] hover:bg-[#5C2D67] text-white border-[#4B2354] px-5 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    {currentIdx >= quiz.questions.length - 1
                      ? "View Results"
                      : "Next Question"}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
