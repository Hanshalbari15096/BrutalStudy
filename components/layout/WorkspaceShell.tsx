"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart } from "ai";
import {
  Award,
  Brain,
  Calendar,
  KeyRound,
  Layers,
  Menu,
  Mic,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Trash2,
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
import { PomodoroWidget } from "@/components/pomodoro/PomodoroWidget";
import { ProviderSettingsModal } from "@/components/providers/ProviderSettingsModal";
import { FlashcardDeck } from "@/components/study/FlashcardDeck";
import { StudyPlanCard } from "@/components/study/StudyPlanCard";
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
  type StoredByokApiKeys,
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
  byokApiKeys: StoredByokApiKeys;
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
  byokApiKeys,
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

  const { messages, setMessages, sendMessage, status, error, stop } = useChat({
    id: thread.id,
    messages: thread.messages,
    transport,
  });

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
      const targetRole = roleOverride ?? activeRole;
      if (roleOverride && roleOverride !== activeRole) {
        onSelectRole(roleOverride);
      }

      requestStartRef.current = performance.now();
      recordedFirstTokenRef.current = false;
      onRecordTtft(null);

      const activeByok: Partial<StoredByokApiKeys> = {};
      if (byokApiKeys.google.trim()) activeByok.google = byokApiKeys.google.trim();
      if (byokApiKeys.openai.trim()) activeByok.openai = byokApiKeys.openai.trim();
      if (byokApiKeys.groq.trim()) activeByok.groq = byokApiKeys.groq.trim();
      const hasByok = Object.keys(activeByok).length > 0;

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
            ...(hasByok ? { apiKeys: activeByok } : {}),
          },
        }
      );
    },
    [
      activeRole,
      byokApiKeys,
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
        googleApiKey={byokApiKeys.google}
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
    omniError,
    fccReachable,
    fccBaseUrl,
    fccBaseUrlOverride,
    fccAuthTokenOverride,
    fccError,
    hasDirectProviders,
    byokApiKeys,
    isLoadingModels,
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
    fetchAvailableModels,
    setSelectedModel,
    setFccConnection,
    setOmniConnection,
    setByokApiKeys,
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
  const [providerSettingsOpen, setProviderSettingsOpen] = useState(false);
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
          .replace(/^fcc:/i, "FCC · "));
  const isModelStandby =
    !hasDirectProviders &&
    !omniReachable &&
    !fccReachable &&
    (selectedModel === "auto" ||
      selectedModel.startsWith("omniroute:") ||
      selectedModel.startsWith("fcc:"));

  const ttftBadgeClass =
    ttftMs === null
      ? "bg-[#F3F1F5] text-[#6B6671]"
      : "bg-[#F2E5F6] text-[#4B2354]";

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
    <div className="flex flex-col h-full bg-[#141216] text-[#FAF9FB]">
      {/* Brand Row */}
      <div className="px-3.5 pt-3.5 pb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="h-6 w-6 rounded-md bg-[#4B2354] inline-flex items-center justify-center shrink-0">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 2V22M2 12H22M4.9 4.9L19.1 19.1M19.1 4.9L4.9 19.1"
                stroke="#F2E5F6"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span className="font-display font-semibold text-sm tracking-tight text-white">
            BrutalStudy
          </span>
        </div>
        <span className="font-mono text-[10px] text-white/45 uppercase">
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
          className="cursor-pointer w-full rounded-lg bg-[#201D24] hover:bg-[#2A2530] border border-white/10 text-white px-3 py-2 text-[13px] font-medium flex items-center gap-2 transition-colors"
        >
          <Plus className="h-4 w-4 text-[#D8B8E2]" />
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
          className="cursor-pointer w-full rounded-lg hover:bg-[#1E1B22] text-white/85 hover:text-white px-3 py-1.5 text-[13px] flex items-center justify-between transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <Calendar className="h-4 w-4 text-white/60" />
            Study Plans
          </span>
          {studyPlans.length > 0 ? (
            <span className="font-mono text-[10px] text-[#D8B8E2]">
              {studyPlans.length}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => {
            haptic.tap();
            setRightRailTab("revision");
            setMobileLeftOpen(false);
            setMobileRightOpen(true);
          }}
          className="cursor-pointer w-full rounded-lg hover:bg-[#1E1B22] text-white/85 hover:text-white px-3 py-1.5 text-[13px] flex items-center justify-between transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <Layers className="h-4 w-4 text-white/60" />
            SM-2 Deck
          </span>
          {dueCardsCount > 0 ? (
            <span className="font-mono text-[10px] text-[#D8B8E2]">
              {dueCardsCount} due
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => {
            haptic.tap();
            setRightRailTab("grades");
            setMobileLeftOpen(false);
            setMobileRightOpen(true);
          }}
          className="cursor-pointer w-full rounded-lg hover:bg-[#1E1B22] text-white/85 hover:text-white px-3 py-1.5 text-[13px] flex items-center justify-between transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <Award className="h-4 w-4 text-white/60" />
            Grade Reports
          </span>
          {assignmentGrades.length > 0 ? (
            <span className="font-mono text-[10px] text-[#D8B8E2]">
              {assignmentGrades.length}
            </span>
          ) : null}
        </button>
      </div>

      {/* Recents Section */}
      <div className="px-3.5 py-1.5 text-[11px] font-medium text-white/45 flex items-center justify-between">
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
                  ? "bg-[#26212C] text-white"
                  : "text-white/70 hover:bg-[#1C1920] hover:text-white"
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
                      isCurrent ? "bg-[#C79CD4]" : "bg-white/25"
                    }`}
                  />
                  <span className="text-[13px] font-normal leading-snug truncate">
                    {thread.title}
                  </span>
                </button>
                <span className="hidden group-hover:inline-block font-mono text-[9px] text-white/40 uppercase shrink-0">
                  {roleMeta.shortLabel}
                </span>
                <button
                  type="button"
                  aria-label={`Delete ${thread.title}`}
                  onClick={() => void deleteThread(thread.id)}
                  className="p-1 opacity-0 group-hover:opacity-75 hover:!opacity-100 text-white/70 hover:text-white cursor-pointer shrink-0 transition-opacity"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Gateway / User Pill */}
      <button
        type="button"
        onClick={() => {
          haptic.tap();
          setProviderSettingsOpen(true);
        }}
        title="Configure API Keys or FCC / OmniRoute Proxy"
        className="w-full p-3 border-t border-white/10 flex items-center justify-between text-xs text-left hover:bg-[#1E1B22] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-6 w-6 rounded-full bg-[#4B2354] text-[#F2E5F6] font-mono text-[10px] font-semibold inline-flex items-center justify-center shrink-0">
            BS
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-white truncate">
              API Keys &amp; Proxy
            </div>
            <div className="font-mono text-[9px] text-white/50 truncate">
              {omniReachable
                ? "OmniRoute Live"
                : fccReachable
                  ? "FCC Proxy Live"
                  : hasDirectProviders
                    ? "Cloud API Ready"
                    : "Gateway Standby · Click to set"}
            </div>
          </div>
        </div>
        <span
          className={`h-2 w-2 rounded-full shrink-0 ${
            omniReachable || fccReachable || hasDirectProviders
              ? "bg-[#C79CD4]"
              : "bg-white/25"
          }`}
        />
      </button>
    </div>
  );

  const rightTabs: Array<{
    id: RightRailTab;
    label: string;
    count: number;
    icon: typeof Brain;
  }> = [
    {
      id: "memory",
      label: "MEM",
      count: chatFacts.length + globalFacts.length,
      icon: Brain,
    },
    {
      id: "plans",
      label: "PLAN",
      count: studyPlans.length,
      icon: Calendar,
    },
    {
      id: "revision",
      label: "DECK",
      count: dueCardsCount,
      icon: Layers,
    },
    {
      id: "grades",
      label: "GRD",
      count: assignmentGrades.length,
      icon: Award,
    },
  ];

  const rightRailContent = (
    <div className="flex flex-col h-full bg-[#FAF9FB] p-3 space-y-3 overflow-y-auto overscroll-contain-panel">
      <PomodoroWidget onOpenTodo={() => setRightRailTab("plans")} />

      <div className="grid grid-cols-4 gap-1 rounded-xl border border-[#E6E2EC] bg-[#F3F1F5] p-1">
        {rightTabs.map((tab) => {
          const Icon = tab.icon;
          const active = rightRailTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                haptic.tap();
                setRightRailTab(tab.id);
              }}
              className={`relative cursor-pointer rounded-lg py-1.5 px-1 font-mono text-[9px] font-semibold uppercase flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active
                  ? "text-white"
                  : "text-[#6B6671] hover:text-[#141216]"
              }`}
            >
              {active ? (
                <motion.span
                  layoutId="right-rail-tab-indicator"
                  transition={SPRING_INDICATOR}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-lg bg-[#141216]"
                />
              ) : null}
              <div className="relative z-10 flex items-center gap-0.5">
                <Icon className="h-3 w-3" />
                <span>{tab.label}</span>
              </div>
              <span
                className={`relative z-10 rounded px-1 text-[8px] font-semibold ${
                  active
                    ? "bg-[#4B2354] text-[#F2E5F6]"
                    : "bg-white text-[#6B6671]"
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {rightRailTab === "memory" ? (
        <MemoryDrawer
          chatFacts={chatFacts}
          globalFacts={globalFacts}
          storageMode={memoryStorageMode}
          isLoading={isLoadingMemory}
          onRefresh={() => void fetchMemoryForChat(activeThread.id)}
          onDeleteFact={(factId) => void deleteMemoryChip(factId)}
        />
      ) : null}

      {rightRailTab === "plans" ? (
        <div className="space-y-3">
          {studyPlans.length === 0 ? (
            <div className="brutal-card p-3 font-mono text-[11px] text-[#6B6671]">
              Switch to <code className="bg-[#F2E5F6] text-[#4B2354] px-1 rounded">/plan</code> and ask for a study schedule to populate Pomodoro tasks here.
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

      {rightRailTab === "revision" ? (
        <FlashcardDeck
          cards={revisionCards}
          onCreateCard={createManualRevisionCard}
          onGradeCard={gradeRevisionCard}
          onDeleteCard={deleteRevisionCardItem}
        />
      ) : null}

      {rightRailTab === "grades" ? (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setGraderModalOpen(true)}
            className="brutal-btn cursor-pointer w-full bg-[#4B2354] hover:bg-[#5C2D67] text-white border-[#4B2354] py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5"
          >
            <Upload className="h-3.5 w-3.5" />
            Grade New Assignment
          </button>

          {assignmentGrades.length === 0 ? (
            <div className="brutal-card p-3 font-mono text-[11px] text-[#6B6671]">
              No graded assignments yet. Click above or type{" "}
              <code className="bg-[#F2E5F6] text-[#4B2354] px-1 rounded">/grade</code>.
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
  );

  return (
    <div className="h-dvh flex overflow-hidden bg-canvas">
      {/* Full-Height Dark Left Sidebar (Claude Style + Black 820 SW) */}
      <aside className="no-print hidden lg:block w-[256px] shrink-0 h-full border-r border-[#242029]">
        {leftRailContent}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Clean Minimal White Header */}
        <header className="no-print bg-white border-b border-[#E6E2EC] px-3 md:px-6 py-2 shrink-0 z-20">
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
                <span className="text-[#6B6671] font-medium hidden sm:inline">
                  Workspace
                </span>
                <span className="text-[#C7C1D0] hidden sm:inline">/</span>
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
                className="hidden md:block brutal-input bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-[#141216] max-w-[205px] cursor-pointer truncate"
              >
                {availableModels.length === 0 ? (
                  <option value="omniroute:auto">OmniRoute : auto</option>
                ) : (
                  availableModels.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.provider === "omniroute"
                        ? `OmniRoute : ${opt.modelId}`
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
                  haptic.tap();
                  setProviderSettingsOpen(true);
                }}
                title="Configure Gemini / OpenAI / Groq API Key or FCC Proxy"
                className={`brutal-btn cursor-pointer px-2.5 py-1 text-xs inline-flex items-center gap-1.5 ${
                  hasDirectProviders || fccReachable || omniReachable
                    ? "bg-white hover:bg-[#FAF9FB] text-[#141216]"
                    : "bg-[#F2E5F6] hover:bg-[#E7D0EE] text-[#4B2354] border-[#DEC6E6]"
                }`}
              >
                <KeyRound className="h-3.5 w-3.5 text-[#4B2354]" />
                <span className="hidden sm:inline">Keys &amp; Proxy</span>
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
                    ? "bg-[#4B2354] text-white border-[#4B2354]"
                    : "bg-white hover:bg-[#FAF9FB] text-[#141216]"
                }`}
              >
                <Mic
                  className={`h-3.5 w-3.5 ${
                    voiceOverlayOpen || activeRole === "voice_duplex"
                      ? "text-[#F2E5F6]"
                      : "text-[#4B2354]"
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
                    ? "bg-[#F2E5F6] text-[#4B2354] border-[#DEC6E6]"
                    : "bg-white text-[#6B6671]"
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
                      ? "bg-[#2E1434] text-white"
                      : lastProviderUsed === "omniroute" || lastProviderUsed === "fcc"
                        ? "bg-[#4B2354] text-white"
                        : "bg-[#F3F1F5] text-[#141216]"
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
                className="hidden lg:inline-flex brutal-btn bg-white hover:bg-[#FAF9FB] text-[#141216] px-2 py-1 text-xs items-center gap-1 cursor-pointer"
              >
                {memoryDrawerOpen ? (
                  <PanelRightClose className="h-4 w-4 text-[#6B6671]" />
                ) : (
                  <PanelRightOpen className="h-4 w-4 text-[#6B6671]" />
                )}
              </button>

              <button
                type="button"
                aria-label="Toggle right drawer"
                onClick={() => {
                  haptic.press();
                  setMobileRightOpen(!mobileRightOpen);
                }}
                className="lg:hidden brutal-btn bg-[#4B2354] text-white border-[#4B2354] px-2 py-1.5 text-xs cursor-pointer"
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
                  className="w-[min(268px,84vw)] h-full border-r border-[#242029] bg-[#141216] flex flex-col"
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
              byokApiKeys={byokApiKeys}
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
            <aside className="no-print hidden lg:block w-[336px] xl:w-[356px] shrink-0 border-l border-[#E6E2EC] h-full bg-[#FAF9FB]">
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
                  className="w-[min(340px,92vw)] h-full border-l border-[#E6E2EC] bg-[#FAF9FB] flex flex-col"
                >
                  <div className="border-b border-[#E6E2EC] bg-white px-3.5 py-2.5 flex items-center justify-between">
                    <span className="font-display font-semibold text-xs text-[#141216]">
                      Pomodoro · Memory · Models
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        haptic.tap();
                        setMobileRightOpen(false);
                      }}
                      className="cursor-pointer p-1 text-[#6B6671] hover:text-[#141216]"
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

      {/* Full-Duplex Multilingual Voice Tutor Overlay */}
      <VoiceDuplexOverlay
        isOpen={voiceOverlayOpen}
        chatId={activeThread.id}
        preferredLanguage={preferredLanguage}
        googleApiKey={byokApiKeys.google}
        onChangeLanguage={setPreferredLanguage}
        onClose={() => setVoiceOverlayOpen(false)}
        onVoiceToolCall={handleVoiceToolCall}
      />

      {/* API Keys & FCC/OmniRoute Proxy Settings Modal */}
      <ProviderSettingsModal
        isOpen={providerSettingsOpen}
        onClose={() => setProviderSettingsOpen(false)}
        byokApiKeys={byokApiKeys}
        onSaveApiKeys={setByokApiKeys}
        fccBaseUrlOverride={fccBaseUrlOverride}
        fccAuthTokenOverride={fccAuthTokenOverride}
        fccReachable={fccReachable}
        fccBaseUrl={fccBaseUrl}
        fccError={fccError}
        onSaveFccConnection={setFccConnection}
        omniBaseUrlOverride={omniBaseUrlOverride}
        omniApiKeyOverride={omniApiKeyOverride}
        omniReachable={omniReachable}
        omniBaseUrl={omniBaseUrl}
        omniError={omniError}
        onSaveOmniConnection={setOmniConnection}
        isLoadingModels={isLoadingModels}
        onRefreshModels={() => fetchAvailableModels()}
      />
    </div>
  );
}
