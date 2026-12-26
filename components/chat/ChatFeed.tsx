"use client";

import { getToolName, isToolUIPart, type UIMessage } from "ai";
import {
  AlertTriangle,
  Brain,
  Check,
  Clock,
  Layers,
  Mic,
  Pencil,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MarkdownContent } from "@/components/chat/MarkdownContent";
import { GradeScorecard } from "@/components/grader/GradeScorecard";
import { JugaadCramCard } from "@/components/jugaad/JugaadCramCard";
import { StudyPlanCard } from "@/components/study/StudyPlanCard";
import { STUDY_ROLES, type StudyRoleId } from "@/lib/ai/prompts";
import type {
  DbAssignmentGrade,
  DbRevisionCard,
  JugaadCheatsheet,
  StudyPlanWithTasks,
  TaskStatus,
} from "@/lib/db/types";

interface ChatFeedProps {
  activeRole: StudyRoleId;
  activeModelLabel?: string;
  isModelStandby?: boolean;
  messages: UIMessage[];
  status: "submitted" | "streaming" | "ready" | "error";
  error?: Error;
  onRunSamplePrompt: (prompt: string) => void;
  onRewindToMessage?: (keepCount: number, prefillPrompt?: string) => void;
  onEditAndResend?: (userMessageIndex: number, newPrompt: string) => void;
  onRetryLastTurn?: () => void;
  onOpenGraderModal: () => void;
  onOpenVoiceOverlay: () => void;
  onStartTaskPomodoro: (taskId: string, taskTitle: string) => void;
  onToggleTaskDone: (taskId: string, currentStatus: TaskStatus) => void;
  onTurnWeakSpotIntoCard: (input: {
    topic: string;
    front_question: string;
    back_answer: string;
  }) => Promise<void>;
}

function RedVioletStarburst() {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M20.5 16H31M19.9 18.25L28.9 23.5M18.25 19.9L23.5 28.9M16 20.5V31M13.75 19.9L8.5 28.9M12.1 18.25L3.1 23.5M11.5 16H1M12.1 13.75L3.1 8.5M13.75 12.1L8.5 3.1M16 11.5V1M18.25 12.1L23.5 3.1M19.9 13.75L28.9 8.5"
        stroke="#4D6943"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle cx="16" cy="16" r="4.6" fill="#4D6943" />
    </svg>
  );
}

const THINKING_PHRASES = [
  "Searching memory…",
  "Digging into concepts…",
  "Researching…",
  "Orchestrating steps…",
  "Checking edge cases…",
  "Synthesizing answer…",
];

function ClaudeThinkingIndicator({ mutedClass }: { mutedClass?: string }) {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setIdx((prev) => (prev + 1) % THINKING_PHRASES.length);
    }, 1400);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <span
      className={`no-print inline-flex items-center gap-2 text-xs font-medium ${mutedClass ?? "text-[#4D6943]"}`}
    >
      <span className="h-2 w-2 rounded-full bg-[#4A6143] breathe-dot shrink-0" />
      <span className="font-serif-studio italic text-[14px] tracking-tight">
        {THINKING_PHRASES[idx]}
      </span>
    </span>
  );
}

export function ChatFeed({
  activeRole,
  activeModelLabel = "OmniRoute",
  isModelStandby = false,
  messages,
  status,
  error,
  onRunSamplePrompt,
  onRewindToMessage,
  onEditAndResend,
  onRetryLastTurn,
  onOpenGraderModal,
  onOpenVoiceOverlay,
  onStartTaskPomodoro,
  onToggleTaskDone,
  onTurnWeakSpotIntoCard,
}: ChatFeedProps) {
  const roleMeta = STUDY_ROLES[activeRole];
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const isBusy = status === "submitted" || status === "streaming";

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, status, error]);

  // Find last user message so error recovery buttons know what prompt failed
  let lastUserIndex = -1;
  let lastUserPromptText = "";
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === "user") {
      lastUserIndex = i;
      lastUserPromptText = messages[i].parts
        .filter((p): p is { type: "text"; text: string } => p.type === "text")
        .map((p) => p.text)
        .join("\n")
        .trim();
      break;
    }
  }

  if (messages.length === 0) {
    const cleanSamplePreview = roleMeta.samplePrompt.replace(/\$O\(n\^2\)\$/g, "O(n²)");
    return (
      <div className="no-print w-full px-4 pb-6 pt-4">
        <div className="w-full max-w-2xl mx-auto text-center space-y-3.5">
          <div className="inline-flex items-center justify-center gap-3.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logos/brutalstudy-lizard-dark.png"
              alt="BrutalStudy"
              className="h-8 sm:h-9 w-auto object-contain shrink-0"
              draggable={false}
            />
            <h1 className="font-serif-studio text-3xl sm:text-[34px] font-normal tracking-tight text-[#1C221A]">
              {activeRole === "jugaad_mode"
                ? "Exam survival mode"
                : `Ready for ${roleMeta.name}`}
            </h1>
          </div>

          <p className="text-sm text-[#6A7467] max-w-lg mx-auto leading-relaxed">
            {roleMeta.tagline}.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
            {activeRole === "assignment_grader" ? (
              <button
                type="button"
                onClick={onOpenGraderModal}
                className="cursor-pointer rounded-full border border-[#D4DFCC] bg-white hover:bg-[#EFF4EA] text-[#1C221A] px-4 py-2 text-xs font-medium inline-flex items-center gap-2 transition-colors"
              >
                <Upload className="h-3.5 w-3.5 text-[#4A6143]" />
                Upload Assignment / Rubric
              </button>
            ) : null}

            {activeRole === "voice_duplex" ? (
              <button
                type="button"
                onClick={onOpenVoiceOverlay}
                className="cursor-pointer rounded-full border border-[#D4DFCC] bg-white hover:bg-[#EFF4EA] text-[#1C221A] px-4 py-2 text-xs font-medium inline-flex items-center gap-2 transition-colors"
              >
                <Mic className="h-3.5 w-3.5 text-[#4A6143]" />
                Open Acoustic Voice Chamber
              </button>
            ) : null}
          </div>

          {/* 3 Crisp Role-Specific Starter Prompt Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 text-left">
            {(
              {
                doubt_solver: [
                  {
                    title: "QuickSort Worst Case",
                    sub: "Why it hits O(n²) and how to avoid it",
                    prompt: "Why does QuickSort degrade to O(n²) in the worst case, and how do we prevent it?",
                  },
                  {
                    title: "Recursion vs Iteration",
                    sub: "Stack memory, base cases & tradeoffs",
                    prompt: "What is the #1 misconception students have about recursion vs iteration, and how do I avoid it?",
                  },
                  {
                    title: "10-Second Complexity Quiz",
                    sub: "Quick diagnostic on Big-O intuition",
                    prompt: "Ask me one sharp diagnostic question comparing O(n), O(n log n), and O(n²).",
                  },
                ],
                study_planner: [
                  {
                    title: "4-Day Exam Sprint",
                    sub: "Balanced Pomodoro blocks for OS",
                    prompt: roleMeta.samplePrompt,
                  },
                  {
                    title: "Tonight's Focus Plan",
                    sub: "2-hour high-impact revision schedule",
                    prompt: "Make a realistic 2-hour Pomodoro study plan for DBMS ACID properties and Indexing.",
                  },
                  {
                    title: "Weak-Topic Catchup",
                    sub: "Prioritize hard chapters without burnout",
                    prompt: "How should I schedule my weak topics first across 3 days with 3 hours per day?",
                  },
                ],
                revision_coach: [
                  {
                    title: "Active Recall Sprint",
                    sub: "Rapid-fire quiz on DBMS Normalization",
                    prompt: roleMeta.samplePrompt,
                  },
                  {
                    title: "Save Weak Concepts",
                    sub: "Drill and schedule SM-2 flashcards",
                    prompt: "Quiz me on OS Deadlocks (Coffman conditions) and save any concept I miss for spaced repetition.",
                  },
                  {
                    title: "Edge-Case Challenge",
                    sub: "Test deep recall before explanations",
                    prompt: "Give me 1 tricky application question on Binary Search Trees without revealing the answer first.",
                  },
                ],
                assignment_grader: [
                  {
                    title: "TCP Congestion",
                    sub: "Grade AIMD & slow start answer",
                    prompt: roleMeta.samplePrompt,
                  },
                  {
                    title: "Binary Search Bug",
                    sub: "Audit loop invariants & edge cases",
                    prompt: "Grade my binary search explanation: it checks mid = (l+r)/2 and stops when l==r.",
                  },
                  {
                    title: "Rubric Check",
                    sub: "Score essay against 40/25/20/15",
                    prompt: "Grade this short answer on normalization (3NF removes transitive dependencies) using the default rubric.",
                  },
                ],
                explainer: [
                  {
                    title: "Bayes' Theorem",
                    sub: "First principles + medical test example",
                    prompt: roleMeta.samplePrompt,
                  },
                  {
                    title: "Backpropagation",
                    sub: "Intuitive chain-rule walkthrough",
                    prompt: "Explain backpropagation from first principles using a simple 2-layer example.",
                  },
                  {
                    title: "Virtual Memory",
                    sub: "Step-by-step paging & TLB analogy",
                    prompt: "Explain virtual memory, page tables, and TLB hits step by step with a real-world analogy.",
                  },
                ],
                jugaad_mode: [
                  {
                    title: "3-Hour Triage",
                    sub: "Tier 1 must-do vs skip list",
                    prompt: roleMeta.samplePrompt,
                  },
                  {
                    title: "Formula Sheet",
                    sub: "High-yield definitions & hooks",
                    prompt: "Give me an 80/20 Jugaad cheat sheet for Operating Systems Deadlocks and Paging.",
                  },
                  {
                    title: "Rapid Mnemonics",
                    sub: "Lock in key exam points fast",
                    prompt: "Give me sticky mnemonics for OSI 7 layers and ACID properties.",
                  },
                ],
                voice_duplex: [
                  {
                    title: "Hinglish Walkthrough",
                    sub: "Stack vs heap overflow in plain talk",
                    prompt: roleMeta.samplePrompt,
                  },
                  {
                    title: "Voice Pomodoro",
                    sub: "Start a live 25-min focus timer",
                    prompt: "Start a 25-minute Pomodoro on Computer Networks.",
                  },
                  {
                    title: "Quick Spoken Quiz",
                    sub: "3 fast verbal recall questions",
                    prompt: "Ask me 3 ultra-short verbal recall questions on SQL joins.",
                  },
                ],
              }[activeRole]
            ).map((card) => (
              <button
                key={card.title}
                type="button"
                onClick={() => onRunSamplePrompt(card.prompt)}
                className="cursor-pointer rounded-xl p-3 bg-white/90 hover:bg-[#EFF4EA] border border-[#E0E7DA] hover:border-[#BBD0AF] transition text-left"
              >
                <div className="text-xs font-semibold text-[#1C221A]">
                  {card.title}
                </div>
                <div className="text-[10.5px] text-[#647060] mt-0.5 leading-snug">
                  {card.sub}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="print-reset-container overscroll-contain-panel flex-1 overflow-y-auto px-4 md:px-6 py-6">
        <div className="max-w-3xl mx-auto space-y-5">
          {messages.map((message, idx) => {
            const isUser = message.role === "user";
            const textParts = message.parts.filter(
              (p): p is { type: "text"; text: string } => p.type === "text"
            );
            const toolParts = message.parts.filter((p) => isToolUIPart(p));
            const fullText = textParts.map((p) => p.text).join("");
            const hasPrintableCram = toolParts.some(
              (p) =>
                getToolName(p) === "generate_jugaad_cheatsheet" &&
                p.state === "output-available"
            );
            const answerCardClass = hasPrintableCram
              ? "group rounded-2xl border border-[#DFE5DA] bg-white p-4 md:p-5 shadow-[0_1px_3px_rgba(27,37,26,0.03)] space-y-3.5"
              : "no-print group rounded-2xl border border-[#343434] bg-[#212121] p-4 md:p-5 shadow-[0_2px_12px_rgba(0,0,0,0.18)] space-y-3.5";
            const answerHeaderBorder = hasPrintableCram
              ? "border-[#EEF3E9]"
              : "border-[#333333]";
            const answerDot = hasPrintableCram ? "bg-[#4D6943]" : "bg-[#7E9775]";
            const answerName = hasPrintableCram ? "text-[#1B251A]" : "text-[#F2F2F2]";
            const answerChip = hasPrintableCram
              ? "bg-[#E9F3E4] text-[#4D6943]"
              : "bg-[#2B3A29] text-[#B8D2AC]";
            const answerAction = hasPrintableCram
              ? "border-[#DFE5DA] bg-[#F5F9F2] hover:bg-[#E9F3E4] text-[#667263] hover:text-[#4D6943]"
              : "border-[#3D3D3D] bg-[#2A2A2A] hover:bg-[#343434] text-[#C9C9C9] hover:text-white";
            const answerMuted = hasPrintableCram ? "text-[#667263]" : "text-[#B5B5B5]";

            if (isUser) {
              const isEditing = editingIndex === idx;
              const isFailedPrompt = Boolean(error) && idx === lastUserIndex;
              return (
                <article
                  key={message.id}
                  className="no-print group ml-auto max-w-[82%] space-y-1.5"
                >
                  <div
                    className={`rounded-2xl rounded-tr-sm border px-4 py-3 text-[#1B251A] ${
                      isFailedPrompt
                        ? "bg-[#FEF2F2] border-[#FCA5A5]"
                        : "bg-[#EEF3E9] border-[#DFE5DA]"
                    }`}
                  >
                    {isEditing ? (
                      <div className="space-y-2 min-w-[260px] sm:min-w-[360px]">
                        <textarea
                          rows={3}
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              setEditingIndex(null);
                            } else if (
                              e.key === "Enter" &&
                              (e.metaKey || e.ctrlKey)
                            ) {
                              e.preventDefault();
                              const trimmed = editDraft.trim();
                              if (trimmed && onEditAndResend) {
                                setEditingIndex(null);
                                onEditAndResend(idx, trimmed);
                              }
                            }
                          }}
                          autoFocus
                          className="w-full rounded-xl border border-[#7E9775] bg-white px-3 py-2 text-sm text-[#1B251A] focus:outline-none focus:ring-2 focus:ring-[#4D6943]/20"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingIndex(null)}
                            className="cursor-pointer rounded-lg border border-[#DFE5DA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#667263] hover:text-[#1B251A] inline-flex items-center gap-1"
                          >
                            <X className="h-3 w-3" />
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={!editDraft.trim() || isBusy}
                            onClick={() => {
                              const trimmed = editDraft.trim();
                              if (!trimmed || !onEditAndResend) return;
                              setEditingIndex(null);
                              onEditAndResend(idx, trimmed);
                            }}
                            className="cursor-pointer rounded-lg bg-[#4D6943] hover:bg-[#405A37] text-white px-2.5 py-1 text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-40"
                          >
                            <Check className="h-3 w-3" />
                            Save &amp; Resend
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm font-normal whitespace-pre-wrap leading-relaxed">
                        {fullText}
                      </p>
                    )}
                  </div>

                  {!isEditing && (onEditAndResend || onRewindToMessage) ? (
                    <div
                      className={`flex items-center justify-end gap-1.5 px-1 transition-opacity ${
                        isFailedPrompt
                          ? "opacity-100"
                          : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
                      }`}
                    >
                      {onEditAndResend ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingIndex(idx);
                            setEditDraft(fullText);
                          }}
                          title="Edit this prompt and resend from here"
                          className="cursor-pointer rounded-md border border-[#DFE5DA] bg-white hover:bg-[#EEF3E9] px-2 py-0.5 font-mono text-[10px] font-medium text-[#667263] hover:text-[#1B251A] inline-flex items-center gap-1 disabled:opacity-40"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                          Edit
                        </button>
                      ) : null}
                      {onRewindToMessage ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onRewindToMessage(idx, fullText)}
                          title="Rewind chat back to this prompt"
                          className="cursor-pointer rounded-md border border-[#DFE5DA] bg-white hover:bg-[#EEF3E9] px-2 py-0.5 font-mono text-[10px] font-medium text-[#667263] hover:text-[#4D6943] inline-flex items-center gap-1 disabled:opacity-40"
                        >
                          <RotateCcw className="h-2.5 w-2.5" />
                          Rewind
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            }

            const hasMessagesAfter = idx < messages.length - 1;

            return (
              <article key={message.id} className={answerCardClass}>
                <div
                  className={`no-print flex items-center justify-between gap-2 pb-2 border-b ${answerHeaderBorder}`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`inline-block h-2 w-2 rounded-full ${answerDot}`} />
                    <span className={`text-xs font-semibold ${answerName}`}>
                      {roleMeta.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {onRewindToMessage && hasMessagesAfter ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onRewindToMessage(idx + 1)}
                        title="Rewind conversation to right after this answer"
                        className={`opacity-0 group-hover:opacity-100 focus-within:opacity-100 cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium inline-flex items-center gap-1 transition-opacity disabled:opacity-40 ${answerAction}`}
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        Rewind here
                      </button>
                    ) : null}
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${answerChip}`}
                    >
                      {roleMeta.slashCommand}
                    </span>
                  </div>
                </div>

                {toolParts.map((part) => {
                  const toolName = getToolName(part);
                  if (part.state !== "output-available") {
                    return (
                      <div
                        key={part.toolCallId}
                        className="no-print rounded-lg border border-[#DFE5DA] bg-[#F5F9F2] px-3 py-2 font-mono text-xs text-[#667263] animate-pulse"
                      >
                        Running {toolName}...
                      </div>
                    );
                  }

                  const out = part.output as Record<string, unknown> | undefined;
                  if (!out) return null;

                  if (toolName === "create_study_plan" && out.plan) {
                    return (
                      <StudyPlanCard
                        key={part.toolCallId}
                        plan={out.plan as StudyPlanWithTasks}
                        onStartTask={onStartTaskPomodoro}
                        onToggleTaskDone={onToggleTaskDone}
                      />
                    );
                  }

                  if (toolName === "control_pomodoro_timer") {
                    const action = String(out.action ?? "start").toUpperCase();
                    const mins = Number(out.duration_minutes ?? 25);
                    const taskTitle =
                      typeof out.task_title === "string" ? out.task_title : null;
                    return (
                      <div
                        key={part.toolCallId}
                        className="no-print rounded-xl border border-[#D9E5D3] bg-[#E9F3E4]/50 px-3.5 py-2.5 text-xs font-medium text-[#4D6943] flex flex-wrap items-center justify-between gap-2"
                      >
                        <span className="inline-flex items-center gap-2 font-mono font-semibold">
                          <Clock className="h-3.5 w-3.5" />
                          POMODORO {action} · {mins}M
                        </span>
                        {taskTitle ? (
                          <span className="rounded-md bg-white border border-[#DFE5DA] text-[#1B251A] px-2 py-0.5 text-[11px]">
                            {taskTitle}
                          </span>
                        ) : null}
                      </div>
                    );
                  }

                  if (
                    (toolName === "schedule_revision_card" ||
                      toolName === "log_quiz_result") &&
                    out.card
                  ) {
                    const card = out.card as DbRevisionCard;
                    return (
                      <div
                        key={part.toolCallId}
                        className="no-print rounded-xl border border-[#DFE5DA] bg-[#F5F9F2] p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#4D6943]">
                            <Layers className="h-3.5 w-3.5" />
                            {toolName === "schedule_revision_card"
                              ? "Flashcard Scheduled"
                              : "SM-2 Review Updated"}
                          </span>
                          <span className="rounded-md bg-[#E9F3E4] text-[#4D6943] px-2 py-0.5 font-mono text-[10px] font-semibold">
                            {card.topic} · {card.interval_days}d
                          </span>
                        </div>
                        <div className="text-xs font-medium text-[#1B251A]">
                          Q: {card.front_question}
                        </div>
                      </div>
                    );
                  }

                  if (toolName === "submit_grade_report" && out.grade) {
                    const grade = out.grade as DbAssignmentGrade;
                    return (
                      <GradeScorecard
                        key={part.toolCallId}
                        report={{
                          title: grade.title,
                          total_score: grade.total_score,
                          max_score: grade.max_score,
                          criteria: grade.criteria_breakdown,
                          strengths: grade.strengths,
                          improvements: grade.improvements,
                        }}
                        onTurnWeakSpotIntoCard={onTurnWeakSpotIntoCard}
                      />
                    );
                  }

                  if (
                    toolName === "generate_jugaad_cheatsheet" &&
                    out.cheatsheet
                  ) {
                    return (
                      <JugaadCramCard
                        key={part.toolCallId}
                        cheatsheet={out.cheatsheet as JugaadCheatsheet}
                      />
                    );
                  }

                  if (toolName === "save_memory_fact" && out.fact) {
                    const fact = out.fact as { topic?: string; category?: string };
                    return (
                      <div
                        key={part.toolCallId}
                        className="no-print rounded-lg border border-[#D9E5D3] bg-[#E9F3E4]/50 text-[#4D6943] px-3 py-1.5 font-mono text-[11px] font-medium inline-flex items-center gap-1.5"
                      >
                        <Brain className="h-3.5 w-3.5" />
                        Saved memory: [{fact.category}] {fact.topic}
                      </div>
                    );
                  }

                  return null;
                })}

                {fullText ? (
                  <div className={hasPrintableCram ? "no-print" : ""}>
                    <MarkdownContent
                      content={fullText}
                      variant={hasPrintableCram ? "light" : "dark"}
                    />
                  </div>
                ) : toolParts.length === 0 ? (
                  <ClaudeThinkingIndicator mutedClass={answerMuted} />
                ) : null}
              </article>
            );
          })}

          {status === "submitted" ? (
            <div className="no-print inline-flex items-center gap-2 rounded-full border border-[#D4DFCC] bg-[#FAFBF7] px-3.5 py-1.5 text-[#3B5135]">
              <ClaudeThinkingIndicator mutedClass="text-[#3B5135]" />
            </div>
          ) : null}

          {error ? (
            <div className="no-print rounded-xl border border-[#4D6943] bg-[#1E291B] text-white p-3.5 space-y-2.5">
              <div className="flex items-start gap-2 font-mono text-xs">
                <AlertTriangle className="h-4 w-4 text-[#E9F3E4] shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  {error.message || "AI failed to answer this prompt."}
                </span>
              </div>

              {lastUserIndex >= 0 ? (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/15">
                  {onEditAndResend ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingIndex(lastUserIndex);
                        setEditDraft(lastUserPromptText);
                      }}
                      className="cursor-pointer rounded-lg bg-white text-[#1B251A] hover:bg-[#E9F3E4] px-2.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1.5"
                    >
                      <Pencil className="h-3 w-3 text-[#4D6943]" />
                      Edit Prompt
                    </button>
                  ) : null}

                  {onRewindToMessage ? (
                    <button
                      type="button"
                      onClick={() =>
                        onRewindToMessage(lastUserIndex, lastUserPromptText)
                      }
                      className="cursor-pointer rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white px-2.5 py-1 text-[11px] font-medium inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Rewind to Input
                    </button>
                  ) : null}

                  {onRetryLastTurn ? (
                    <button
                      type="button"
                      onClick={onRetryLastTurn}
                      className="cursor-pointer rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white px-2.5 py-1 text-[11px] font-medium inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Retry
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          <div ref={bottomRef} />
        </div>
      </div>
    </div>
  );
}
