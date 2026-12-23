"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart } from "ai";
import {
  Award,
  Brain,
  Calendar,
  ClipboardCheck,
  Layers,
  Menu,
  Mic,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  Vibrate,
  VibrateOff,
  X,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChatFeed } from "@/components/chat/ChatFeed";
import { CommandInput } from "@/components/chat/CommandInput";
import { RoleSwitcher } from "@/components/chat/RoleSwitcher";
import { GraderModal } from "@/components/grader/GraderModal";
import { GradeScorecard } from "@/components/grader/GradeScorecard";
import { JugaadBanner } from "@/components/jugaad/JugaadBanner";
import { MemoryDrawer } from "@/components/memory/MemoryDrawer";
import { OpenCodeWidget } from "@/components/opencode/OpenCodeWidget";
import { PomodoroWidget } from "@/components/pomodoro/PomodoroWidget";
import { FlashcardDeck } from "@/components/study/FlashcardDeck";
import { QuizStudio } from "@/components/study/QuizStudio";
import { VisualFlashcardStudio } from "@/components/study/VisualFlashcardStudio";
import { StudyPlanCard } from "@/components/study/StudyPlanCard";
import { SelfImprovementStudio } from "@/components/optimizer/SelfImprovementStudio";
import { SelfImproveWidget } from "@/components/optimizer/SelfImproveWidget";
import { VoiceDuplexOverlay } from "@/components/voice/VoiceDuplexOverlay";
import {
  STUDY_ROLES,
  type StudyRoleId,
} from "@/lib/ai/prompts";
import type { PomodoroMode, TaskStatus } from "@/lib/db/types";
import {
  haptic,
  isHapticsEnabled,
  setHapticsEnabled,
} from "@/lib/haptics";
import {
  MOTION_EASE_DRAWER,
  MOTION_EASE_OUT,
  SPRING_INDICATOR,
} from "@/lib/motion/tokens";
import {
  useStudyStore,
  type LocalStudyThread,
  type RightRailTab,
} from "@/lib/store/useStudyStore";

interface ExternalDispatchRequest {
  seq: number;
  prompt: string;
  role?: StudyRoleId;
}

interface ThreadChatPaneProps {
  thread: LocalStudyThread;
  activeRole: StudyRoleId;
  preferredLanguage: string;
  selectedModel: string;
  activeModelLabel: string;
  isModelStandby: boolean;
  fccBaseUrlOverride: string;
  fccAuthTokenOverride: string;
  omniBaseUrlOverride: string;
  omniApiKeyOverride: string;
  externalDispatch: ExternalDispatchRequest | null;
  onSelectRole: (role: StudyRoleId) => void;
  onToggleMemory: () => void;
  onOpenGraderModal: () => void;
  onOpenVoiceOverlay: (langHint?: string) => void;
  onActivateJugaad: (hours: number, subject?: string | null) => void;
  onSyncMessages: (
    threadId: string,
    messages: LocalStudyThread["messages"]
  ) => void;
  onRecordTtft: (ms: number | null) => void;
  onRecordRouting: (info: {
    providerUsed: string | null;
    modelUsed: string | null;
    fallbackUsed: boolean;
  }) => void;
  onTurnCompleted: (threadId: string) => void;
  onToolOutput: (toolCallId: string, toolName: string, output: unknown) => void;
  onStartTaskPomodoro: (taskId: string, taskTitle: string) => void;
  onToggleTaskDone: (taskId: string, currentStatus: TaskStatus) => void;
  onTurnWeakSpotIntoCard: (input: {
    topic: string;
    front_question: string;
    back_answer: string;
  }) => Promise<void>;
}

function ThreadChatPane({
  thread,
  activeRole,
  preferredLanguage,
  selectedModel,
  activeModelLabel,
  isModelStandby,
  fccBaseUrlOverride,
  fccAuthTokenOverride,
  omniBaseUrlOverride,
  omniApiKeyOverride,
  externalDispatch,
  onSelectRole,
  onToggleMemory,
  onOpenGraderModal,
  onOpenVoiceOverlay,
  onActivateJugaad,
  onSyncMessages,
  onRecordTtft,
  onRecordRouting,
  onTurnCompleted,
  onToolOutput,
  onStartTaskPomodoro,
  onToggleTaskDone,
  onTurnWeakSpotIntoCard,
}: ThreadChatPaneProps) {
  const requestStartRef = useRef<number | null>(null);
  const recordedFirstTokenRef = useRef(false);
  const prevStatusRef = useRef<string>("ready");
  const lastDispatchedSeqRef = useRef<number>(0);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        fetch: async (input, init) => {
          const res = await globalThis.fetch(input, init);
          const providerUsed = res.headers.get("X-Provider-Used");
          const modelUsed = res.headers.get("X-Model-Used");
          const fallbackUsed = res.headers.get("X-Fallback-Used") === "true";
          if (providerUsed || modelUsed) {
            onRecordRouting({ providerUsed, modelUsed, fallbackUsed });
          }
          return res;
        },
      }),
    [onRecordRouting]
  );

  const {
    messages,
    setMessages,
    sendMessage,
    clearError,
    status,
    error,
    stop,
  } = useChat({
    id: thread.id,
    messages: thread.messages,
    transport,
  });

  const [draftRequest, setDraftRequest] = useState<{
    seq: number;
    text: string;
  } | null>(null);
  const draftSeqRef = useRef(0);

  useEffect(() => {
    if (
      thread.loadedFromDb &&
      messages.length === 0 &&
      thread.messages.length > 0 &&
      status === "ready"
    ) {
      setMessages(thread.messages);
    }
  }, [messages.length, setMessages, status, thread.loadedFromDb, thread.messages]);

  useEffect(() => {
    if (messages.length > 0 || thread.messages.length > 0) {
      onSyncMessages(thread.id, messages);
    }
  }, [messages, onSyncMessages, thread.id, thread.messages.length]);

  useEffect(() => {
    for (const msg of messages) {
      if (msg.role !== "assistant") continue;
      for (const part of msg.parts) {
        if (isToolUIPart(part) && part.state === "output-available") {
          onToolOutput(part.toolCallId, getToolName(part), part.output);
        }
      }
    }
  }, [messages, onToolOutput]);

  useEffect(() => {
    if (
      status === "streaming" &&
      requestStartRef.current !== null &&
      !recordedFirstTokenRef.current
    ) {
      const last = messages[messages.length - 1];
      const hasText =
        last?.role === "assistant" &&
        last.parts.some(
          (part) => part.type === "text" && part.text.trim().length > 0
        );
      if (hasText) {
        onRecordTtft(Math.round(performance.now() - requestStartRef.current));
        recordedFirstTokenRef.current = true;
      }
    }

    if (
      (prevStatusRef.current === "streaming" ||
        prevStatusRef.current === "submitted") &&
      status === "ready"
    ) {
      onTurnCompleted(thread.id);
    }
    prevStatusRef.current = status;
  }, [messages, onRecordTtft, onTurnCompleted, status, thread.id]);

  const isBusy = status === "submitted" || status === "streaming";

  const dispatchPrompt = useCallback(
    (prompt: string, roleOverride?: StudyRoleId) => {
      if (!prompt.trim() || isBusy) return;
      clearError();
      const targetRole = roleOverride ?? activeRole;
      if (roleOverride && roleOverride !== activeRole) {
        onSelectRole(roleOverride);
      }

      requestStartRef.current = performance.now();
      recordedFirstTokenRef.current = false;
      onRecordTtft(null);

      void sendMessage(
        { text: prompt },
        {
          body: {
            chatId: thread.id,
            role: targetRole,
            preferredLanguage,
            model: selectedModel,
            ...(fccBaseUrlOverride ? { fccBaseUrl: fccBaseUrlOverride } : {}),
            ...(fccAuthTokenOverride ? { fccAuthToken: fccAuthTokenOverride } : {}),
            ...(omniBaseUrlOverride ? { omniBaseUrl: omniBaseUrlOverride } : {}),
            ...(omniApiKeyOverride ? { omniApiKey: omniApiKeyOverride } : {}),
          },
        }
      );
    },
    [
      activeRole,
      clearError,
      fccAuthTokenOverride,
      fccBaseUrlOverride,
      isBusy,
      omniApiKeyOverride,
      omniBaseUrlOverride,
      onRecordTtft,
      onSelectRole,
      preferredLanguage,
      selectedModel,
      sendMessage,
      thread.id,
    ]
  );

  const persistRewindCount = useCallback(
    (keepCount: number) => {
      void fetch(`/api/chats/${encodeURIComponent(thread.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rewindToCount: keepCount }),
      }).catch(() => {});
    },
    [thread.id]
  );

  const handleRewindToMessage = useCallback(
    (keepCount: number, prefillPrompt?: string) => {
      if (isBusy) {
        void stop();
      }
      haptic.tap();
      clearError();
      const kept = messages.slice(0, Math.max(0, keepCount));
      setMessages(kept);
      onSyncMessages(thread.id, kept);
      persistRewindCount(kept.length);
      if (typeof prefillPrompt === "string") {
        draftSeqRef.current += 1;
        setDraftRequest({ seq: draftSeqRef.current, text: prefillPrompt });
      }
    },
    [
      clearError,
      isBusy,
      messages,
      onSyncMessages,
      persistRewindCount,
      setMessages,
      stop,
      thread.id,
    ]
  );

  const handleEditAndResend = useCallback(
    (userMessageIndex: number, newPrompt: string) => {
      const cleaned = newPrompt.trim();
      if (!cleaned) return;
      if (isBusy) {
        void stop();
      }
      haptic.press();
      clearError();
      const kept = messages.slice(0, Math.max(0, userMessageIndex));
      setMessages(kept);
      onSyncMessages(thread.id, kept);
      persistRewindCount(kept.length);
      dispatchPrompt(cleaned);
    },
    [
      clearError,
      dispatchPrompt,
      isBusy,
      messages,
      onSyncMessages,
      persistRewindCount,
      setMessages,
      stop,
      thread.id,
    ]
  );

  const handleRetryLastTurn = useCallback(() => {
    let lastUserIdx = -1;
    let lastUserText = "";
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === "user") {
        lastUserIdx = i;
        lastUserText = messages[i].parts
          .filter((p): p is { type: "text"; text: string } => p.type === "text")
          .map((p) => p.text)
          .join("\n")
          .trim();
        break;
      }
    }
    if (lastUserIdx < 0 || !lastUserText) return;
    handleEditAndResend(lastUserIdx, lastUserText);
  }, [handleEditAndResend, messages]);

  useEffect(() => {
    if (
      externalDispatch &&
      externalDispatch.seq > lastDispatchedSeqRef.current &&
      !isBusy
    ) {
      lastDispatchedSeqRef.current = externalDispatch.seq;
      dispatchPrompt(externalDispatch.prompt, externalDispatch.role);
    }
  }, [dispatchPrompt, externalDispatch, isBusy]);

  const isEmpty = messages.length === 0;

  return (
    <div
      className={`flex-1 flex flex-col min-h-0 bg-canvas ${
        isEmpty ? "justify-center overflow-y-auto pb-10" : ""
      }`}
    >
      <ChatFeed
        activeRole={activeRole}
        activeModelLabel={activeModelLabel}
        isModelStandby={isModelStandby}
        messages={messages}
        status={status}
        error={error}
        onRunSamplePrompt={(prompt) => dispatchPrompt(prompt)}
        onRewindToMessage={handleRewindToMessage}
        onEditAndResend={handleEditAndResend}
        onRetryLastTurn={handleRetryLastTurn}
        onOpenGraderModal={onOpenGraderModal}
        onOpenVoiceOverlay={() => onOpenVoiceOverlay()}
        onStartTaskPomodoro={onStartTaskPomodoro}
        onToggleTaskDone={onToggleTaskDone}
        onTurnWeakSpotIntoCard={onTurnWeakSpotIntoCard}
      />
      <CommandInput
        activeRole={activeRole}
        preferredLanguage={preferredLanguage}
        activeModelShort={activeModelLabel}
        draftRequest={draftRequest}
        centered={isEmpty}
        isBusy={isBusy}
        onSelectRole={onSelectRole}
        onToggleMemory={onToggleMemory}
        onOpenGraderModal={onOpenGraderModal}
        onOpenVoiceOverlay={onOpenVoiceOverlay}
        onActivateJugaad={onActivateJugaad}
        onSubmitPrompt={dispatchPrompt}
        onStop={() => void stop()}
      />
    </div>
  );
}

export function WorkspaceShell() {
  const {
    threads,
    activeThreadId,
    activeRole,
    preferredLanguage,
    selectedModel,
    availableModels,
    omniReachable,
    omniBaseUrl,
    omniBaseUrlOverride,
    omniApiKeyOverride,
    fccReachable,
    fccBaseUrl,
    fccBaseUrlOverride,
    fccAuthTokenOverride,
    opencodeInstalled,
    hasDirectProviders,
    lastProviderUsed,
    lastModelUsed,
    lastFallbackUsed,
    ttftMs,
    memoryDrawerOpen,
    rightRailTab,
    mobileLeftOpen,
    mobileRightOpen,
    isHydratingChats,
    chatFacts,
    globalFacts,
    memoryStorageMode,
    isLoadingMemory,
    studyPlans,
    revisionCards,
    assignmentGrades,
    graderModalOpen,
    voiceOverlayOpen,
    jugaadExamHours,
    jugaadDeadlineMs,
    jugaadSubject,
    hydrateFromServer,
    hydratePomodoroFromStorage,
    refreshThreadsMeta,
    fetchMemoryForChat,
    deleteMemoryChip,
    setGraderModalOpen,
    setVoiceOverlayOpen,
    setJugaadCountdown,
    startPomodoro,
    pausePomodoro,
    resetPomodoro,
    switchPomodoroMode,
    toggleTaskDone,
    createManualRevisionCard,
    gradeRevisionCard,
    deleteRevisionCardItem,
    applyToolOutputOnce,
    setRightRailTab,
    setActiveRole,
    setPreferredLanguage,
    setSelectedModel,
    setLastRoutingInfo,
    createThread,
    selectThread,
    deleteThread,
    setThreadMessages,
    setTtftMs,
    toggleMemoryDrawer,
    setMobileLeftOpen,
    setMobileRightOpen,
  } = useStudyStore();

  const [externalDispatch, setExternalDispatch] =
    useState<ExternalDispatchRequest | null>(null);
  const [hapticsOn, setHapticsOn] = useState(true);
  const [visualStudioOpen, setVisualStudioOpen] = useState(false);
  const [quizStudioOpen, setQuizStudioOpen] = useState(false);
  const [optimizerStudioOpen, setOptimizerStudioOpen] = useState(false);
  const seqRef = useRef(0);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    setHapticsOn(isHapticsEnabled());
    hydratePomodoroFromStorage();
    void hydrateFromServer();
  }, [hydrateFromServer, hydratePomodoroFromStorage]);

  const activeThread =
    threads.find((t) => t.id === activeThreadId) ?? threads[0];
  const activeRoleMeta = STUDY_ROLES[activeRole];

  const selectedModelMeta = availableModels.find((m) => m.id === selectedModel);
  const activeModelLabel =
    selectedModelMeta?.label ??
    (selectedModel === "auto"
      ? hasDirectProviders
        ? "AUTO ROUTER"
        : "GATEWAY PROXY"
      : selectedModel
          .replace(/^omniroute:/i, "OmniRoute : ")
          .replace(/^opencode:/i, "OpenCode · ")
          .replace(/^fcc:/i, "FCC · "));
  const isModelStandby =
    !hasDirectProviders &&
    !omniReachable &&
    !fccReachable &&
    !(selectedModel.startsWith("opencode:") && opencodeInstalled) &&
    (selectedModel === "auto" ||
      selectedModel.startsWith("omniroute:") ||
      selectedModel.startsWith("opencode:") ||
      selectedModel.startsWith("fcc:"));

  const ttftBadgeClass =
    ttftMs === null
      ? "bg-[#F2F2F2] text-[#8B908C]"
      : "bg-[#E9F3E4] text-[#4D6943]";

  const dueCardsCount = revisionCards.filter(
    (c) => new Date(c.next_review_at).getTime() <= Date.now()
  ).length;

  function handleTurnCompleted(threadId: string) {
    window.setTimeout(() => {
      void fetchMemoryForChat(threadId);
      void refreshThreadsMeta();
    }, 900);
    window.setTimeout(() => {
      void fetchMemoryForChat(threadId);
    }, 2500);
  }

  function handleStartTaskPomodoro(taskId: string, taskTitle: string) {
    void startPomodoro({
      mode: "focus",
      durationMinutes: 25,
      taskId,
      taskTitle,
    });
  }

  function handleGradeModalSubmit(payload: {
    title: string;
    submissionText: string;
    rubricText: string;
  }) {
    setActiveRole("assignment_grader");
    const rubricSection = payload.rubricText
      ? `\n\nRUBRIC:\n${payload.rubricText}`
      : "\n\nRUBRIC: Use the standard 4-criterion academic rubric (Accuracy 40%, Depth & Reasoning 25%, Structure & Clarity 20%, Completeness 15%).";
    const prompt = `Grade this assignment titled "${payload.title}" and call \`submit_grade_report\` with the complete breakdown.${rubricSection}\n\nSUBMISSION:\n${payload.submissionText}`;
    seqRef.current += 1;
    setExternalDispatch({
      seq: seqRef.current,
      prompt,
      role: "assignment_grader",
    });
  }

  function handleOpenVoiceOverlay(langHint?: string) {
    setActiveRole("voice_duplex");
    if (langHint) {
      setPreferredLanguage(langHint);
    }
    setVoiceOverlayOpen(true);
  }

  function handleSelectRole(role: StudyRoleId) {
    setActiveRole(role);
    if (role === "voice_duplex") {
      setVoiceOverlayOpen(true);
    }
  }

  async function handleVoiceToolCall(
    name: string,
    args: Record<string, unknown>
  ) {
    if (name === "control_pomodoro_timer") {
      const action = String(args.action ?? "start");
      const mode: PomodoroMode =
        args.mode === "short_break" || args.mode === "long_break"
          ? args.mode
          : "focus";
      const durationMinutes =
        typeof args.duration_minutes === "number"
          ? args.duration_minutes
          : Number(args.duration_minutes) || 25;
      const taskTitle =
        typeof args.task_title === "string" ? args.task_title : null;

      if (action === "start") {
        await startPomodoro({
          mode,
          durationMinutes,
          taskTitle,
        });
      } else if (action === "pause") {
        pausePomodoro();
      } else if (action === "reset") {
        resetPomodoro();
      } else if (action === "switch_mode") {
        switchPomodoroMode(mode, durationMinutes);
      }
    } else if (name === "save_memory_fact") {
      try {
        await fetch("/api/memory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scope: args.scope === "chat" ? "chat" : "global",
            chatId: activeThread.id,
            category: args.category ?? "weak_topic",
            topic: args.topic ?? "Voice Note",
            fact_text: args.fact_text ?? "",
          }),
        });
        await fetchMemoryForChat(activeThread.id);
      } catch {
        // ignore network errors
      }
    }
  }

  const leftRailContent = (
    <div className="flex flex-col h-full bg-[#1E291B] text-[#EEF3E9]">
      {/* Brand Row */}
      <div className="px-3.5 pt-3.5 pb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="h-6 w-6 rounded-md bg-[#4F6A47] inline-flex items-center justify-center shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logos/pasted-image-1.png"
              alt="Logo"
              width="16"
              height="16"
              className="h-4 w-4"
              draggable={false}
            />
          </span>
          <span className="font-display font-semibold text-sm tracking-tight text-[#EAF0E6]">
            BrutalStudy
          </span>
        </div>
        <span className="font-mono text-[10px] text-[#84907E] uppercase">
          {isHydratingChats
            ? "Sync..."
            : memoryStorageMode === "supabase"
              ? "Synced"
              : "Local"}
        </span>
      </div>

      {/* Primary New Chat + Quick Nav (Claude sidebar style) */}
      <div className="px-2.5 pb-3 space-y-1">
        <button
          type="button"
          onClick={() => void createThread(activeRole)}
          className="cursor-pointer w-full rounded-lg bg-[#283426] hover:bg-[#2F3D2B] border border-[#3C4A39] text-[#E6EDE2] px-3 py-2 text-[13px] font-medium flex items-center gap-2 transition-colors"
        >
          <Plus className="h-4 w-4 text-[#CFE2C9]" />
          <span>New</span>
        </button>

        <button
          type="button"
          onClick={() => {
            haptic.tap();
            setRightRailTab("plans");
            setMobileLeftOpen(false);
            setMobileRightOpen(true);
          }}
          className="cursor-pointer w-full rounded-lg bg-[#273224] hover:bg-[#2D3A29] text-[#CCD7C8] hover:text-[#EEF3E9] px-3 py-1.5 text-[13px] flex items-center justify-between transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <Calendar className="h-4 w-4 text-[#97A48E]" />
            Study Plans
          </span>
          {studyPlans.length > 0 ? (
            <span className="font-mono text-[10px] text-[#A9B8A1]">
              {studyPlans.length}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => {
            haptic.tap();
            setVisualStudioOpen(true);
            setMobileLeftOpen(false);
          }}
          className="cursor-pointer w-full rounded-lg hover:bg-[#273224] text-[#CCD7C8] hover:text-[#EEF3E9] px-3 py-1.5 text-[13px] flex items-center justify-between transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 text-[#97A48E]" />
            Flashcards
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            haptic.tap();
            setQuizStudioOpen(true);
            setMobileLeftOpen(false);
          }}
          className="cursor-pointer w-full rounded-lg hover:bg-[#273224] text-[#CCD7C8] hover:text-[#EEF3E9] px-3 py-1.5 text-[13px] flex items-center justify-between transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <ClipboardCheck className="h-4 w-4 text-[#97A48E]" />
            Quiz
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            haptic.tap();
            setRightRailTab("grades");
            setMobileLeftOpen(false);
            setMobileRightOpen(true);
          }}
          className="cursor-pointer w-full rounded-lg hover:bg-[#273224] text-[#CCD7C8] hover:text-[#EEF3E9] px-3 py-1.5 text-[13px] flex items-center justify-between transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <Award className="h-4 w-4 text-[#97A48E]" />
            Grade Reports
          </span>
          {assignmentGrades.length > 0 ? (
            <span className="font-mono text-[10px] text-[#A9B8A1]">
              {assignmentGrades.length}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => {
            haptic.tap();
            setOptimizerStudioOpen(true);
            setMobileLeftOpen(false);
          }}
          className="cursor-pointer w-full rounded-lg hover:bg-[#273224] text-[#CCD7C8] hover:text-[#EEF3E9] px-3 py-1.5 text-[13px] flex items-center justify-between transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <TrendingUp className="h-4 w-4 text-[#B6C5AE]" />
            Self-Improve
          </span>
        </button>
      </div>

      {/* Recents Section */}
      <div className="px-3.5 py-1.5 text-[11px] font-medium text-[#879380] flex items-center justify-between">
        <span>Recents</span>
        <span className="font-mono text-[10px]">{threads.length}</span>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain-panel px-2 pb-2 space-y-0.5">
        {threads.map((thread) => {
          const isCurrent = thread.id === activeThread.id;
          const roleMeta = STUDY_ROLES[thread.role];
          return (
            <div
              key={thread.id}
              className={`group rounded-lg transition-colors ${
                isCurrent
                  ? "bg-[#2F3D2B] text-[#EEF3E9]"
                  : "text-[#B9C4B2] hover:bg-[#273224] hover:text-[#EEF3E9]"
              }`}
            >
              <div className="flex items-center justify-between gap-1 px-2.5 py-1.5">
                <button
                  type="button"
                  onClick={() => void selectThread(thread.id)}
                  className="flex-1 text-left cursor-pointer min-w-0 flex items-center gap-2"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                      isCurrent ? "bg-[#B9C8B1]" : "bg-[#6F7D67]"
                    }`}
                  />
                  <span className="text-[13px] font-normal leading-snug truncate">
                    {thread.title}
                  </span>
                </button>
                <span className="hidden group-hover:inline-block font-mono text-[9px] text-[#88947F] uppercase shrink-0">
                  {roleMeta.shortLabel}
                </span>
                <button
                  type="button"
                  aria-label={`Delete ${thread.title}`}
                  onClick={() => void deleteThread(thread.id)}
                  className="p-1 opacity-0 group-hover:opacity-75 hover:!opacity-100 text-[#B9C4B2] hover:text-[#EEF3E9] cursor-pointer shrink-0 transition-opacity"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Gateway / User Pill */}
      <div className="p-3 border-t border-[#2A3527] flex items-center justify-between text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-6 w-6 rounded-full bg-[#4E6547] text-[#D3E7CC] font-mono text-[10px] font-semibold inline-flex items-center justify-center shrink-0">
            N
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-[#ECF2E8] truncate">
              Study Workspace
            </div>
            <div className="font-mono text-[9px] text-[#8B9682] truncate">
              {selectedModel.startsWith("opencode:") && opencodeInstalled
                ? "OpenCode Live"
                : omniReachable
                  ? "OmniRoute Live"
                  : fccReachable
                    ? "FCC Proxy Live"
                    : hasDirectProviders
                      ? "Cloud API Ready"
                      : "Gateway Standby"}
            </div>
          </div>
        </div>
        <span
          className={`h-2 w-2 rounded-full shrink-0 ${
            omniReachable ||
            fccReachable ||
            (selectedModel.startsWith("opencode:") && opencodeInstalled)
              ? "bg-[#B6C5AE]"
              : "bg-[#7C8876]"
          }`}
        />
      </div>
    </div>
  );

  const rightRailContent = (
    <div className="relative h-full bg-[#EBF2E5] overflow-y-auto overscroll-contain-panel">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="pointer-events-none select-none absolute left-1/2 -translate-x-1/2 bottom-[130px] h-20 w-20 text-white/30"
        fill="currentColor"
      >
        <path d="M12 1.5C12.9 8.2 15.8 11.1 22.5 12 15.8 12.9 12.9 15.8 12 22.5 11.1 15.8 8.2 12.9 1.5 12 8.2 11.1 11.1 8.2 12 1.5Z" />
      </svg>
      <div className="relative z-10 p-3 flex flex-col gap-3">
      <PomodoroWidget onOpenTodo={() => setRightRailTab("plans")} />

      <SelfImproveWidget onOpenStudio={() => setOptimizerStudioOpen(true)} />

      <OpenCodeWidget
        onSendOutputToChat={(ocPrompt, ocOutput, ocModelId) => {
          setExternalDispatch((prev) => ({
            seq: (prev?.seq ?? 0) + 1,
            prompt: `OpenCode (${ocModelId}) completed task "${ocPrompt}":\n\n${ocOutput}\n\nPlease summarize key takeaways or help me continue from this.`,
          }));
          setMobileRightOpen(false);
        }}
      />

      {rightRailTab === "plans" ? (
        <div className="space-y-3">
          {studyPlans.length === 0 ? (
            <div className="brutal-card p-3 font-mono text-[11px] text-[#667263]">
              Switch to <code className="bg-[#E9F3E4] text-[#4D6943] px-1 rounded">/plan</code> and ask for a study schedule to populate Pomodoro tasks here.
            </div>
          ) : (
            studyPlans.map((plan) => (
              <StudyPlanCard
                key={plan.id}
                plan={plan}
                compact
                onStartTask={handleStartTaskPomodoro}
                onToggleTaskDone={(id, st) => void toggleTaskDone(id, st)}
              />
            ))
          )}
        </div>
      ) : null}

      {rightRailTab === "grades" ? (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setGraderModalOpen(true)}
            className="brutal-btn cursor-pointer w-full bg-[#4D6943] hover:bg-[#405A37] text-white border-[#4D6943] py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5"
          >
            <Upload className="h-3.5 w-3.5" />
            Grade New Assignment
          </button>

          {assignmentGrades.length === 0 ? (
            <div className="brutal-card p-3 font-mono text-[11px] text-[#667263]">
              No graded assignments yet. Click above or type{" "}
              <code className="bg-[#E9F3E4] text-[#4D6943] px-1 rounded">/grade</code>.
            </div>
          ) : (
            assignmentGrades.map((grade) => (
              <GradeScorecard
                key={grade.id}
                compact
                report={{
                  title: grade.title,
                  total_score: grade.total_score,
                  max_score: grade.max_score,
                  criteria: grade.criteria_breakdown,
                  strengths: grade.strengths,
                  improvements: grade.improvements,
                }}
              />
            ))
          )}
        </div>
      ) : null}
      </div>
    </div>
  );

  return (
    <div className="h-dvh flex overflow-hidden bg-canvas">
      {/* Full-Height Dark Left Sidebar (Claude Style + Black 820 SW) */}
      <aside className="no-print hidden lg:block w-[256px] shrink-0 h-full border-r border-[#283426]">
        {leftRailContent}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Clean Minimal White Header */}
        <header className="no-print bg-[#FEFEFE] border-b border-[#E8EDE6] px-3 md:px-6 py-2 shrink-0 z-20">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                aria-label="Toggle threads sidebar"
                onClick={() => {
                  haptic.press();
                  setMobileLeftOpen(!mobileLeftOpen);
                }}
                className="lg:hidden brutal-btn bg-white px-2 py-1.5 text-xs cursor-pointer"
              >
                <Menu className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-1 text-xs min-w-0">
                <span className="text-[#747D75] font-medium hidden sm:inline">
                  Workspace
                </span>
                <span className="text-[#AAB2A9] hidden sm:inline">/</span>
                <RoleSwitcher
                  activeRole={activeRole}
                  onSelectRole={handleSelectRole}
                  direction="down"
                  variant="header"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <select
                aria-label="Active AI Model"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                title={
                  omniReachable
                    ? `OmniRoute Online (${omniBaseUrl})`
                    : fccReachable
                      ? `FCC Online (${fccBaseUrl})`
                      : "Select AI Model"
                }
                className="hidden md:block brutal-input bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-[#4E5A50] max-w-[205px] cursor-pointer truncate"
              >
                {availableModels.length === 0 ? (
                  <option value="omniroute:auto">OmniRoute : auto</option>
                ) : (
                  availableModels.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.provider === "omniroute"
                        ? `OmniRoute : ${opt.modelId}`
                        : opt.provider === "opencode"
                          ? `OpenCode : ${opt.modelId}`
                          : opt.provider === "fcc"
                            ? `FCC : ${opt.modelId}`
                            : opt.label}
                    </option>
                  ))
                )}
                {availableModels.length > 0 &&
                !availableModels.some((m) => m.id === selectedModel) ? (
                  <option value={selectedModel}>{selectedModel}</option>
                ) : null}
              </select>

              <button
                type="button"
                onClick={() => {
                  haptic.start();
                  setVisualStudioOpen(true);
                }}
                title="Open Visual Flashcard Maker (from handwritten notes)"
                className="brutal-btn cursor-pointer px-2.5 py-1 text-xs inline-flex items-center gap-1.5 bg-[#EDF5E9] hover:bg-[#E3EFDD] text-[#43553C] border-[#DAE6D4]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#4D6943]" />
                <span className="hidden sm:inline">Flashcards</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  haptic.start();
                  handleOpenVoiceOverlay();
                }}
                title="Turn on mic · Voice Tutor mode"
                className={`brutal-btn cursor-pointer px-2.5 py-1 text-xs inline-flex items-center gap-1.5 ${
                  voiceOverlayOpen || activeRole === "voice_duplex"
                    ? "bg-[#4D6943] text-white border-[#4D6943]"
                    : "bg-[#FEFEFE] hover:bg-[#F6FAF3] text-[#22281E]"
                }`}
              >
                <Mic
                  className={`h-3.5 w-3.5 ${
                    voiceOverlayOpen || activeRole === "voice_duplex"
                      ? "text-[#E9F3E4]"
                      : "text-[#4D6943]"
                  }`}
                />
                <span className="hidden sm:inline">Voice Tutor</span>
              </button>

              <button
                type="button"
                aria-label={hapticsOn ? "Mute haptics" : "Enable haptics"}
                title={hapticsOn ? "Haptics ON" : "Haptics OFF"}
                onClick={() => {
                  const next = !hapticsOn;
                  setHapticsEnabled(next);
                  setHapticsOn(next);
                  if (next) haptic.tap();
                }}
                className={`brutal-btn cursor-pointer px-2 py-1 text-xs inline-flex items-center ${
                  hapticsOn
                    ? "bg-[#EDF5E9] text-[#4D6943] border-[#DAE6D4]"
                    : "bg-[#FEFEFE] text-[#7B857C]"
                }`}
              >
                {hapticsOn ? (
                  <Vibrate className="h-3.5 w-3.5" />
                ) : (
                  <VibrateOff className="h-3.5 w-3.5" />
                )}
              </button>

              <div
                data-testid="ttft-badge"
                className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold uppercase ${ttftBadgeClass}`}
              >
                TTFT {ttftMs !== null ? `${ttftMs}ms` : "--"}
              </div>

              {lastProviderUsed ? (
                <div
                  title={
                    lastModelUsed
                      ? `Last reply served by ${lastProviderUsed} (${lastModelUsed})`
                      : `Last reply served by ${lastProviderUsed}`
                  }
                  className={`hidden xl:inline-flex items-center rounded-lg px-2 py-1 font-mono text-[10px] font-semibold uppercase max-w-[165px] truncate ${
                    lastFallbackUsed
                      ? "bg-[#1E291B] text-white"
                      : lastProviderUsed === "omniroute" || lastProviderUsed === "fcc"
                        ? "bg-[#4D6943] text-white"
                        : "bg-[#EFF2EC] text-[#39443A]"
                  }`}
                >
                  {lastProviderUsed}
                  {lastFallbackUsed ? " (fallback)" : ""}
                  {lastModelUsed ? `: ${lastModelUsed.replace(/^anthropic\//, "")}` : ""}
                </div>
              ) : null}

              <button
                type="button"
                aria-label="Toggle right context panel"
                onClick={() => {
                  haptic.tap();
                  toggleMemoryDrawer();
                }}
                className="hidden lg:inline-flex brutal-btn bg-[#FEFEFE] hover:bg-[#F6FAF3] text-[#2E362E] px-2 py-1 text-xs items-center gap-1 cursor-pointer"
              >
                {memoryDrawerOpen ? (
                  <PanelRightClose className="h-4 w-4 text-[#7B857C]" />
                ) : (
                  <PanelRightOpen className="h-4 w-4 text-[#7B857C]" />
                )}
              </button>

              <button
                type="button"
                aria-label="Toggle right drawer"
                onClick={() => {
                  haptic.press();
                  setMobileRightOpen(!mobileRightOpen);
                }}
                className="lg:hidden brutal-btn bg-[#4D6943] text-white border-[#4D6943] px-2 py-1.5 text-xs cursor-pointer"
              >
                <Brain className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Emergency Jugaad Mode Banner */}
        {activeRole === "jugaad_mode" ? (
          <JugaadBanner
            examHoursLeft={jugaadExamHours}
            examDeadlineMs={jugaadDeadlineMs}
            subjectLabel={jugaadSubject}
            onSetExamHours={(hrs) => setJugaadCountdown(hrs)}
          />
        ) : null}

        {/* Inner Workspace Body */}
        <div className="flex-1 flex min-h-0 relative">
          <AnimatePresence>
            {mobileLeftOpen ? (
              <motion.div
                key="mobile-left-drawer"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                className="no-print lg:hidden fixed inset-0 z-40 flex"
              >
                <motion.div
                  initial={reduceMotion ? { opacity: 0 } : { x: "-100%" }}
                  animate={reduceMotion ? { opacity: 1 } : { x: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { x: "-100%" }}
                  transition={{ duration: 0.28, ease: MOTION_EASE_DRAWER }}
                  className="w-[min(268px,84vw)] h-full border-r border-[#2A3527] bg-[#1E291B] flex flex-col"
                >
                  <div className="border-b border-white/10 px-3 py-2 flex items-center justify-between text-white">
                    <span className="font-display font-semibold text-xs">
                      Conversations
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        haptic.tap();
                        setMobileLeftOpen(false);
                      }}
                      className="cursor-pointer p-1 text-white/70 hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex-1 min-h-0">{leftRailContent}</div>
                </motion.div>
                <button
                  type="button"
                  aria-label="Close threads overlay"
                  onClick={() => setMobileLeftOpen(false)}
                  className="flex-1 bg-black/50 backdrop-blur-[1px]"
                />
              </motion.div>
            ) : null}
          </AnimatePresence>

          <main className="flex-1 flex flex-col min-w-0 min-h-0">
            <ThreadChatPane
              key={activeThread.id}
              thread={activeThread}
              activeRole={activeRole}
              preferredLanguage={preferredLanguage}
              selectedModel={selectedModel}
              activeModelLabel={activeModelLabel}
              isModelStandby={isModelStandby}
              fccBaseUrlOverride={fccBaseUrlOverride}
              fccAuthTokenOverride={fccAuthTokenOverride}
              omniBaseUrlOverride={omniBaseUrlOverride}
              omniApiKeyOverride={omniApiKeyOverride}
              externalDispatch={externalDispatch}
              onSelectRole={handleSelectRole}
              onToggleMemory={toggleMemoryDrawer}
              onOpenGraderModal={() => setGraderModalOpen(true)}
              onOpenVoiceOverlay={handleOpenVoiceOverlay}
              onActivateJugaad={(hrs, subj) => setJugaadCountdown(hrs, subj)}
              onSyncMessages={setThreadMessages}
              onRecordTtft={setTtftMs}
              onRecordRouting={setLastRoutingInfo}
              onTurnCompleted={handleTurnCompleted}
              onToolOutput={applyToolOutputOnce}
              onStartTaskPomodoro={handleStartTaskPomodoro}
              onToggleTaskDone={(id, st) => void toggleTaskDone(id, st)}
              onTurnWeakSpotIntoCard={async (input) => {
                await createManualRevisionCard(input);
                setRightRailTab("revision");
              }}
            />
          </main>

          {memoryDrawerOpen ? (
            <aside className="no-print hidden lg:block w-[336px] xl:w-[356px] shrink-0 border-l border-[#DFE6DA] h-full bg-[#EBF2E5]">
              {rightRailContent}
            </aside>
          ) : null}

          <AnimatePresence>
            {mobileRightOpen ? (
              <motion.div
                key="mobile-right-drawer"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                className="no-print lg:hidden fixed inset-0 z-40 flex justify-end"
              >
                <button
                  type="button"
                  aria-label="Close right drawer overlay"
                  onClick={() => setMobileRightOpen(false)}
                  className="flex-1 bg-black/50 backdrop-blur-[1px]"
                />
                <motion.div
                  initial={reduceMotion ? { opacity: 0 } : { x: "100%" }}
                  animate={reduceMotion ? { opacity: 1 } : { x: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { x: "100%" }}
                  transition={{ duration: 0.28, ease: MOTION_EASE_DRAWER }}
                  className="w-[min(340px,92vw)] h-full border-l border-[#DFE6DA] bg-[#EBF2E5] flex flex-col"
                >
                  <div className="border-b border-[#E2E7DE] bg-[#FEFEFE] px-3.5 py-2.5 flex items-center justify-between">
                    <span className="font-display font-semibold text-xs text-[#1B251A]">
                      Pomodoro · Memory · Models
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        haptic.tap();
                        setMobileRightOpen(false);
                      }}
                      className="cursor-pointer p-1 text-[#667263] hover:text-[#1B251A]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain-panel">
                    {rightRailContent}
                  </div>
                </motion.div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </div>

      {/* Assignment Grader Upload / Paste Modal */}
      <GraderModal
        isOpen={graderModalOpen}
        onClose={() => setGraderModalOpen(false)}
        onSubmitAssignment={handleGradeModalSubmit}
      />

      {/* Handwritten-Style Visual Flashcard Studio */}
      <VisualFlashcardStudio
        isOpen={visualStudioOpen}
        onClose={() => setVisualStudioOpen(false)}
        onSaveToSm2={createManualRevisionCard}
      />

      {/* Interactive Quiz Maker Studio */}
      <QuizStudio
        isOpen={quizStudioOpen}
        onClose={() => setQuizStudioOpen(false)}
      />

      {/* Self-Improving Agent Studio */}
      <SelfImprovementStudio
        isOpen={optimizerStudioOpen}
        onClose={() => setOptimizerStudioOpen(false)}
      />

      {/* Full-Duplex Multilingual Voice Tutor Overlay */}
      <VoiceDuplexOverlay
        isOpen={voiceOverlayOpen}
        chatId={activeThread.id}
        preferredLanguage={preferredLanguage}
        onChangeLanguage={setPreferredLanguage}
        onClose={() => setVoiceOverlayOpen(false)}
        onSaveNotesToChat={(notesText) => {
          seqRef.current += 1;
          setExternalDispatch({
            seq: seqRef.current,
            prompt: `Organize and summarize these Voice Tutor notes cleanly:\n\n${notesText}`,
            role: "doubt_solver",
          });
        }}
        onVoiceToolCall={handleVoiceToolCall}
      />
    </div>
  );
}
