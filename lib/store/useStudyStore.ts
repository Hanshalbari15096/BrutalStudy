"use client";

import type { UIMessage } from "ai";
import { create } from "zustand";
import type { AvailableModelOption } from "@/lib/ai/fcc";
import { isValidStudyRole, type StudyRoleId } from "@/lib/ai/prompts";
import type {
  DbAssignmentGrade,
  DbChat,
  DbMemoryFact,
  DbMessage,
  DbRevisionCard,
  JugaadCheatsheet,
  PomodoroMode,
  StudyPlanWithTasks,
  TaskStatus,
} from "@/lib/db/types";
import { haptic } from "@/lib/haptics";

export interface LocalStudyThread {
  id: string;
  title: string;
  role: StudyRoleId;
  messages: UIMessage[];
  loadedFromDb: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PomodoroTimerState {
  mode: PomodoroMode;
  durationMinutes: number;
  isRunning: boolean;
  targetEndAtMs: number | null;
  remainingMsWhenPaused: number;
  activeTaskId: string | null;
  activeTaskTitle: string | null;
  sessionId: string | null;
}

export type RightRailTab = "memory" | "plans" | "revision" | "grades";

const MODE_DEFAULT_MINUTES: Record<PomodoroMode, number> = {
  focus: 25,
  short_break: 5,
  long_break: 15,
};

const ACTIVE_CHAT_STORAGE_KEY = "brutalstudy_active_chat_id";
const POMODORO_STORAGE_KEY = "brutalstudy_pomodoro_v1";
const SELECTED_MODEL_STORAGE_KEY = "brutalstudy_selected_model";
const FCC_URL_STORAGE_KEY = "brutalstudy_fcc_url";
const FCC_TOKEN_STORAGE_KEY = "brutalstudy_fcc_token";
const OMNI_URL_STORAGE_KEY = "brutalstudy_omni_url";
const OMNI_KEY_STORAGE_KEY = "brutalstudy_omni_key";
const OPENCODE_STORAGE_KEY = "brutalstudy_opencode_v1";

function loadSelectedModel(): string {
  if (typeof window === "undefined") return "google:gemini-2.5-flash";
  try {
    const saved = window.localStorage.getItem(SELECTED_MODEL_STORAGE_KEY);
    if (!saved || saved === "auto" || saved === "omniroute:auto") {
      return "google:gemini-2.5-flash";
    }
    return saved;
  } catch {
    return "google:gemini-2.5-flash";
  }
}

function persistSelectedModel(modelId: string) {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SELECTED_MODEL_STORAGE_KEY, modelId);
    } catch {
      // ignore storage errors
    }
  }
}

function loadFccConnection(): { baseUrl: string; authToken: string } {
  if (typeof window === "undefined") return { baseUrl: "", authToken: "" };
  try {
    return {
      baseUrl: window.localStorage.getItem(FCC_URL_STORAGE_KEY) || "",
      authToken: window.localStorage.getItem(FCC_TOKEN_STORAGE_KEY) || "",
    };
  } catch {
    return { baseUrl: "", authToken: "" };
  }
}

function persistFccConnection(baseUrl: string, authToken: string) {
  if (typeof window !== "undefined") {
    try {
      if (baseUrl) {
        window.localStorage.setItem(FCC_URL_STORAGE_KEY, baseUrl);
      } else {
        window.localStorage.removeItem(FCC_URL_STORAGE_KEY);
      }
      if (authToken) {
        window.localStorage.setItem(FCC_TOKEN_STORAGE_KEY, authToken);
      } else {
        window.localStorage.removeItem(FCC_TOKEN_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
}

function loadOmniConnection(): { baseUrl: string; apiKey: string } {
  if (typeof window === "undefined") return { baseUrl: "", apiKey: "" };
  try {
    return {
      baseUrl: window.localStorage.getItem(OMNI_URL_STORAGE_KEY) || "",
      apiKey: window.localStorage.getItem(OMNI_KEY_STORAGE_KEY) || "",
    };
  } catch {
    return { baseUrl: "", apiKey: "" };
  }
}

function persistOmniConnection(baseUrl: string, apiKey: string) {
  if (typeof window !== "undefined") {
    try {
      if (baseUrl) {
        window.localStorage.setItem(OMNI_URL_STORAGE_KEY, baseUrl);
      } else {
        window.localStorage.removeItem(OMNI_URL_STORAGE_KEY);
      }
      if (apiKey) {
        window.localStorage.setItem(OMNI_KEY_STORAGE_KEY, apiKey);
      } else {
        window.localStorage.removeItem(OMNI_KEY_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
}

function loadOpenCodeLocal(): {
  connectedIds: string[];
  selectedModelId: string;
} {
  if (typeof window === "undefined") {
    return { connectedIds: [], selectedModelId: "" };
  }
  try {
    const raw = window.localStorage.getItem(OPENCODE_STORAGE_KEY);
    if (!raw) return { connectedIds: [], selectedModelId: "" };
    const parsed = JSON.parse(raw) as {
      connectedIds?: unknown;
      selectedModelId?: unknown;
    };
    const connectedIds = Array.isArray(parsed.connectedIds)
      ? parsed.connectedIds.filter(
          (v): v is string => typeof v === "string" && v.trim().length > 0
        )
      : [];
    const selectedModelId =
      typeof parsed.selectedModelId === "string"
        ? parsed.selectedModelId.trim()
        : "";
    return { connectedIds, selectedModelId };
  } catch {
    return { connectedIds: [], selectedModelId: "" };
  }
}

function persistOpenCodeLocal(connectedIds: string[], selectedModelId: string) {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        OPENCODE_STORAGE_KEY,
        JSON.stringify({ connectedIds, selectedModelId })
      );
    } catch {
      // ignore storage errors
    }
  }
}

function makeUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "00000000-0000-4000-8000-000000000000";
}

function saveLastActiveChatId(id: string) {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(ACTIVE_CHAT_STORAGE_KEY, id);
    } catch {
      // ignore storage errors
    }
  }
}

export function getSavedActiveChatId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(ACTIVE_CHAT_STORAGE_KEY);
  } catch {
    return null;
  }
}

function persistPomodoroState(state: PomodoroTimerState) {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(POMODORO_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage errors
    }
  }
}

function loadPomodoroState(): PomodoroTimerState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(POMODORO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PomodoroTimerState>;
    const mode: PomodoroMode =
      parsed.mode === "short_break" || parsed.mode === "long_break"
        ? parsed.mode
        : "focus";
    const durationMinutes =
      typeof parsed.durationMinutes === "number" && parsed.durationMinutes > 0
        ? parsed.durationMinutes
        : MODE_DEFAULT_MINUTES[mode];

    return {
      mode,
      durationMinutes,
      isRunning: Boolean(parsed.isRunning),
      targetEndAtMs:
        typeof parsed.targetEndAtMs === "number" ? parsed.targetEndAtMs : null,
      remainingMsWhenPaused:
        typeof parsed.remainingMsWhenPaused === "number"
          ? parsed.remainingMsWhenPaused
          : durationMinutes * 60_000,
      activeTaskId: parsed.activeTaskId ?? null,
      activeTaskTitle: parsed.activeTaskTitle ?? null,
      sessionId: parsed.sessionId ?? null,
    };
  } catch {
    return null;
  }
}

function dbMessagesToUiMessages(rows: DbMessage[]): UIMessage[] {
  return rows
    .filter((r) => r.sender === "user" || r.sender === "assistant")
    .map((r) => ({
      id: r.id,
      role: r.sender === "user" ? ("user" as const) : ("assistant" as const),
      parts: [{ type: "text" as const, text: r.content }],
    }));
}

function dbChatToThread(
  chat: DbChat,
  messages: UIMessage[] = [],
  loadedFromDb = false
): LocalStudyThread {
  const role: StudyRoleId = isValidStudyRole(chat.active_role)
    ? chat.active_role
    : "doubt_solver";
  return {
    id: chat.id,
    title: chat.title,
    role,
    messages,
    loadedFromDb,
    createdAt: new Date(chat.created_at).getTime(),
    updatedAt: new Date(chat.updated_at).getTime(),
  };
}

function deriveThreadTitle(messages: UIMessage[], fallback: string): string {
  if (fallback !== "New Study Session") return fallback;
  const firstUser = messages.find((m) => m.role === "user");
  if (!firstUser) return fallback;
  const textPart = firstUser.parts.find(
    (p): p is { type: "text"; text: string } => p.type === "text"
  );
  const raw = textPart?.text.trim() ?? "";
  if (!raw) return fallback;
  const cleaned = raw.replace(/\s+/g, " ");
  return cleaned.length > 34 ? `${cleaned.slice(0, 34)}...` : cleaned;
}

const FALLBACK_INITIAL_ID = "00000000-0000-4000-8000-000000000001";

const DEFAULT_POMODORO: PomodoroTimerState = {
  mode: "focus",
  durationMinutes: 25,
  isRunning: false,
  targetEndAtMs: null,
  remainingMsWhenPaused: 25 * 60_000,
  activeTaskId: null,
  activeTaskTitle: null,
  sessionId: null,
};

interface StudyState {
  threads: LocalStudyThread[];
  activeThreadId: string;
  activeRole: StudyRoleId;
  preferredLanguage: string;
  selectedModel: string;
  availableModels: AvailableModelOption[];
  omniReachable: boolean;
  omniConfigured: boolean;
  omniHasKey: boolean;
  omniBaseUrl: string;
  omniBaseUrlOverride: string;
  omniApiKeyOverride: string;
  omniError: string | null;
  fccReachable: boolean;
  fccConfigured: boolean;
  fccBaseUrl: string;
  fccBaseUrlOverride: string;
  fccAuthTokenOverride: string;
  fccError: string | null;
  opencodeInstalled: boolean;
  opencodeVersion: string | null;
  opencodeServiceUrl: string | null;
  opencodeModels: AvailableModelOption[];
  opencodeConnectedIds: string[];
  opencodeSelectedModelId: string;
  opencodeLoading: boolean;
  opencodeError: string | null;
  totalRemoteModels: number;
  hasDirectProviders: boolean;
  isLoadingModels: boolean;
  lastProviderUsed: string | null;
  lastModelUsed: string | null;
  lastFallbackUsed: boolean;
  ttftMs: number | null;
  memoryDrawerOpen: boolean;
  rightRailTab: RightRailTab;
  mobileLeftOpen: boolean;
  mobileRightOpen: boolean;

  isHydratingChats: boolean;
  chatFacts: DbMemoryFact[];
  globalFacts: DbMemoryFact[];
  memoryStorageMode: "supabase" | "local-fallback";
  isLoadingMemory: boolean;

  pomodoro: PomodoroTimerState;
  studyPlans: StudyPlanWithTasks[];
  revisionCards: DbRevisionCard[];
  assignmentGrades: DbAssignmentGrade[];
  graderModalOpen: boolean;
  voiceOverlayOpen: boolean;
  jugaadExamHours: number | null;
  jugaadDeadlineMs: number | null;
  jugaadSubject: string | null;
  processedToolCallIds: Record<string, true>;

  hydrateFromServer: (preferredThreadId?: string | null) => Promise<void>;
  hydratePomodoroFromStorage: () => void;
  fetchStudyPlans: () => Promise<void>;
  fetchRevisionCards: () => Promise<void>;
  fetchAssignmentGrades: () => Promise<void>;
  refreshThreadsMeta: () => Promise<void>;
  fetchMemoryForChat: (chatId: string) => Promise<void>;
  deleteMemoryChip: (factId: string) => Promise<void>;
  setGraderModalOpen: (open: boolean) => void;
  setVoiceOverlayOpen: (open: boolean) => void;
  setJugaadCountdown: (hours: number, subject?: string | null) => void;

  startPomodoro: (opts?: {
    mode?: PomodoroMode;
    durationMinutes?: number;
    taskId?: string | null;
    taskTitle?: string | null;
    sessionId?: string | null;
    skipApiLog?: boolean;
  }) => Promise<void>;
  pausePomodoro: () => void;
  resetPomodoro: () => void;
  switchPomodoroMode: (mode: PomodoroMode, durationMinutes?: number) => void;
  completePomodoro: () => Promise<void>;

  toggleTaskDone: (taskId: string, currentStatus: TaskStatus) => Promise<void>;
  createManualRevisionCard: (input: {
    topic: string;
    front_question: string;
    back_answer: string;
  }) => Promise<void>;
  gradeRevisionCard: (cardId: string, quality: number) => Promise<void>;
  deleteRevisionCardItem: (cardId: string) => Promise<void>;

  applyToolOutputOnce: (
    toolCallId: string,
    toolName: string,
    output: unknown
  ) => void;

  setRightRailTab: (tab: RightRailTab) => void;
  setActiveRole: (role: StudyRoleId) => void;
  setPreferredLanguage: (language: string) => void;
  fetchAvailableModels: (searchQuery?: string) => Promise<void>;
  setSelectedModel: (modelId: string) => void;
  setFccConnection: (baseUrl: string, authToken?: string) => Promise<void>;
  setOmniConnection: (baseUrl: string, apiKey?: string) => Promise<void>;
  fetchOpenCodeModels: (opts?: {
    refresh?: boolean;
    query?: string;
  }) => Promise<void>;
  connectOpenCodeModel: (modelId: string, activateForChat?: boolean) => void;
  disconnectOpenCodeModel: (modelId: string) => void;
  setOpenCodeSelectedModel: (modelId: string, activateForChat?: boolean) => void;
  setLastRoutingInfo: (info: {
    providerUsed: string | null;
    modelUsed: string | null;
    fallbackUsed: boolean;
  }) => void;
  createThread: (role?: StudyRoleId) => Promise<string>;
  selectThread: (threadId: string) => Promise<void>;
  deleteThread: (threadId: string) => Promise<void>;
  setThreadMessages: (threadId: string, messages: UIMessage[]) => void;
  setTtftMs: (ms: number | null) => void;
  toggleMemoryDrawer: () => void;
  setMobileLeftOpen: (open: boolean) => void;
  setMobileRightOpen: (open: boolean) => void;
}

export const useStudyStore = create<StudyState>((set, get) => ({
  threads: [
    {
      id: FALLBACK_INITIAL_ID,
      title: "New Study Session",
      role: "doubt_solver",
      messages: [],
      loadedFromDb: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  ],
  activeThreadId: FALLBACK_INITIAL_ID,
  activeRole: "doubt_solver",
  preferredLanguage: "Auto",
  selectedModel: "google:gemini-2.5-flash",
  availableModels: [],
  omniReachable: false,
  omniConfigured: false,
  omniHasKey: false,
  omniBaseUrl: "",
  omniBaseUrlOverride: "",
  omniApiKeyOverride: "",
  omniError: null,
  fccReachable: false,
  fccConfigured: false,
  fccBaseUrl: "",
  fccBaseUrlOverride: "",
  fccAuthTokenOverride: "",
  fccError: null,
  opencodeInstalled: false,
  opencodeVersion: null,
  opencodeServiceUrl: null,
  opencodeModels: [],
  opencodeConnectedIds: [],
  opencodeSelectedModelId: "",
  opencodeLoading: false,
  opencodeError: null,
  totalRemoteModels: 0,
  hasDirectProviders: false,
  isLoadingModels: false,
  lastProviderUsed: null,
  lastModelUsed: null,
  lastFallbackUsed: false,
  ttftMs: null,
  memoryDrawerOpen: true,
  rightRailTab: "memory",
  mobileLeftOpen: false,
  mobileRightOpen: false,

  isHydratingChats: true,
  chatFacts: [],
  globalFacts: [],
  memoryStorageMode: "local-fallback",
  isLoadingMemory: false,

  pomodoro: DEFAULT_POMODORO,
  studyPlans: [],
  revisionCards: [],
  assignmentGrades: [],
  graderModalOpen: false,
  voiceOverlayOpen: false,
  jugaadExamHours: 3,
  jugaadDeadlineMs: null,
  jugaadSubject: null,
  processedToolCallIds: {},

  hydratePomodoroFromStorage: () => {
    const saved = loadPomodoroState();
    if (!saved) return;
    set({ pomodoro: saved });
    if (saved.isRunning && saved.targetEndAtMs !== null && saved.targetEndAtMs <= Date.now()) {
      void get().completePomodoro();
    }
  },

  hydrateFromServer: async (preferredThreadId) => {
    set({ isHydratingChats: true });
    try {
      const savedId = preferredThreadId ?? getSavedActiveChatId();
      const qs = savedId ? `?chatId=${encodeURIComponent(savedId)}` : "";
      const res = await fetch(`/api/chats${qs}`);
      if (!res.ok) throw new Error("Failed to hydrate chats");
      const data = (await res.json()) as {
        chats: DbChat[];
        activeChatId: string;
        messages: DbMessage[];
        storageMode: "supabase" | "local-fallback";
      };

      const activeMessages = dbMessagesToUiMessages(data.messages ?? []);
      const hydratedThreads = data.chats.map((c) =>
        dbChatToThread(
          c,
          c.id === data.activeChatId ? activeMessages : [],
          c.id === data.activeChatId
        )
      );

      const activeThread =
        hydratedThreads.find((t) => t.id === data.activeChatId) ??
        hydratedThreads[0];

      const fccConn = loadFccConnection();
      const omniConn = loadOmniConnection();
      const ocLocal = loadOpenCodeLocal();
      set({
        selectedModel: loadSelectedModel(),
        fccBaseUrlOverride: fccConn.baseUrl,
        fccAuthTokenOverride: fccConn.authToken,
        omniBaseUrlOverride: omniConn.baseUrl,
        omniApiKeyOverride: omniConn.apiKey,
        opencodeConnectedIds: ocLocal.connectedIds,
        opencodeSelectedModelId: ocLocal.selectedModelId,
      });
      void get().fetchAvailableModels();
      void get().fetchOpenCodeModels();

      if (activeThread) {
        saveLastActiveChatId(activeThread.id);
        set({
          threads: hydratedThreads,
          activeThreadId: activeThread.id,
          activeRole: activeThread.role,
          memoryStorageMode: data.storageMode,
          isHydratingChats: false,
        });
        await Promise.all([
          get().fetchMemoryForChat(activeThread.id),
          get().fetchStudyPlans(),
          get().fetchRevisionCards(),
          get().fetchAssignmentGrades(),
        ]);
      } else {
        set({ isHydratingChats: false });
      }
    } catch {
      set({ isHydratingChats: false });
    }
  },

  fetchStudyPlans: async () => {
    try {
      const res = await fetch("/api/pomodoro");
      if (!res.ok) return;
      const data = (await res.json()) as { plans: StudyPlanWithTasks[] };
      set({ studyPlans: data.plans ?? [] });
    } catch {
      // ignore
    }
  },

  fetchRevisionCards: async () => {
    try {
      const res = await fetch("/api/revision");
      if (!res.ok) return;
      const data = (await res.json()) as { cards: DbRevisionCard[] };
      set({ revisionCards: data.cards ?? [] });
    } catch {
      // ignore
    }
  },

  fetchAssignmentGrades: async () => {
    try {
      const res = await fetch("/api/grades");
      if (!res.ok) return;
      const data = (await res.json()) as { grades: DbAssignmentGrade[] };
      set({ assignmentGrades: data.grades ?? [] });
    } catch {
      // ignore
    }
  },

  setGraderModalOpen: (graderModalOpen) => set({ graderModalOpen }),

  setVoiceOverlayOpen: (voiceOverlayOpen) => set({ voiceOverlayOpen }),

  setJugaadCountdown: (hours, subject) => {
    const safeHours = Math.max(0.25, Math.min(72, hours));
    set((state) => ({
      jugaadExamHours: safeHours,
      jugaadDeadlineMs: Date.now() + safeHours * 3_600_000,
      jugaadSubject:
        subject !== undefined ? subject : state.jugaadSubject,
    }));
  },

  refreshThreadsMeta: async () => {
    try {
      const res = await fetch("/api/chats");
      if (!res.ok) return;
      const data = (await res.json()) as { chats: DbChat[] };
      set((state) => {
        const existingMap = new Map(state.threads.map((t) => [t.id, t]));
        const merged = data.chats.map((c) => {
          const prev = existingMap.get(c.id);
          if (prev) {
            return {
              ...prev,
              title: c.title,
              updatedAt: new Date(c.updated_at).getTime(),
            };
          }
          return dbChatToThread(c, [], false);
        });
        return { threads: merged.length > 0 ? merged : state.threads };
      });
    } catch {
      // ignore
    }
  },

  fetchMemoryForChat: async (chatId) => {
    set({ isLoadingMemory: true });
    try {
      const res = await fetch(
        `/api/memory?chatId=${encodeURIComponent(chatId)}`
      );
      if (!res.ok) throw new Error("Failed to fetch memory");
      const data = (await res.json()) as {
        chatFacts: DbMemoryFact[];
        globalFacts: DbMemoryFact[];
        storageMode: "supabase" | "local-fallback";
      };
      set({
        chatFacts: data.chatFacts ?? [],
        globalFacts: data.globalFacts ?? [],
        memoryStorageMode: data.storageMode ?? "local-fallback",
        isLoadingMemory: false,
      });
    } catch {
      set({ isLoadingMemory: false });
    }
  },

  deleteMemoryChip: async (factId) => {
    set((state) => ({
      chatFacts: state.chatFacts.filter((f) => f.id !== factId),
      globalFacts: state.globalFacts.filter((f) => f.id !== factId),
    }));

    try {
      await fetch(`/api/memory/${encodeURIComponent(factId)}`, {
        method: "DELETE",
      });
    } catch {
      await get().fetchMemoryForChat(get().activeThreadId);
    }
  },

  startPomodoro: async (opts) => {
    const prev = get().pomodoro;
    const mode = opts?.mode ?? prev.mode;
    const isFreshConfig =
      opts?.durationMinutes !== undefined ||
      opts?.mode !== undefined ||
      opts?.taskTitle !== undefined ||
      opts?.taskId !== undefined;

    const durationMinutes =
      opts?.durationMinutes ??
      (opts?.mode ? MODE_DEFAULT_MINUTES[opts.mode] : prev.durationMinutes);

    const remainingMs = isFreshConfig
      ? durationMinutes * 60_000
      : prev.remainingMsWhenPaused > 0
        ? prev.remainingMsWhenPaused
        : durationMinutes * 60_000;

    const next: PomodoroTimerState = {
      mode,
      durationMinutes,
      isRunning: true,
      targetEndAtMs: Date.now() + remainingMs,
      remainingMsWhenPaused: remainingMs,
      activeTaskId:
        opts?.taskId !== undefined ? opts.taskId : prev.activeTaskId,
      activeTaskTitle:
        opts?.taskTitle !== undefined ? opts.taskTitle : prev.activeTaskTitle,
      sessionId:
        opts?.sessionId !== undefined ? opts.sessionId : prev.sessionId,
    };

    persistPomodoroState(next);
    set({ pomodoro: next });

    if (!opts?.skipApiLog) {
      try {
        const res = await fetch("/api/pomodoro", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: next.mode,
            duration_minutes: next.durationMinutes,
            taskId: next.activeTaskId,
            completed: false,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { session: { id: string } };
          const withSession = { ...get().pomodoro, sessionId: data.session.id };
          persistPomodoroState(withSession);
          set({ pomodoro: withSession });
        }
      } catch {
        // ignore API sync errors; local timer remains authoritative
      }
    }
  },

  pausePomodoro: () => {
    const prev = get().pomodoro;
    if (!prev.isRunning) return;
    const remaining = prev.targetEndAtMs
      ? Math.max(0, prev.targetEndAtMs - Date.now())
      : prev.remainingMsWhenPaused;
    const next: PomodoroTimerState = {
      ...prev,
      isRunning: false,
      targetEndAtMs: null,
      remainingMsWhenPaused: remaining,
    };
    persistPomodoroState(next);
    set({ pomodoro: next });
  },

  resetPomodoro: () => {
    const prev = get().pomodoro;
    const next: PomodoroTimerState = {
      ...prev,
      isRunning: false,
      targetEndAtMs: null,
      remainingMsWhenPaused: prev.durationMinutes * 60_000,
      sessionId: null,
    };
    persistPomodoroState(next);
    set({ pomodoro: next });
  },

  switchPomodoroMode: (mode, durationMinutes) => {
    const mins = durationMinutes ?? MODE_DEFAULT_MINUTES[mode];
    const prev = get().pomodoro;
    const next: PomodoroTimerState = {
      ...prev,
      mode,
      durationMinutes: mins,
      isRunning: false,
      targetEndAtMs: null,
      remainingMsWhenPaused: mins * 60_000,
      sessionId: null,
    };
    persistPomodoroState(next);
    set({ pomodoro: next });
  },

  completePomodoro: async () => {
    const prev = get().pomodoro;
    const next: PomodoroTimerState = {
      ...prev,
      isRunning: false,
      targetEndAtMs: null,
      remainingMsWhenPaused: prev.durationMinutes * 60_000,
      sessionId: null,
    };
    persistPomodoroState(next);
    set({ pomodoro: next });

    try {
      await fetch("/api/pomodoro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: prev.sessionId,
          taskId: prev.activeTaskId,
          mode: prev.mode,
          duration_minutes: prev.durationMinutes,
          completed: true,
        }),
      });
      await get().fetchStudyPlans();
    } catch {
      // ignore
    }
  },

  toggleTaskDone: async (taskId, currentStatus) => {
    const nextStatus: TaskStatus = currentStatus === "done" ? "todo" : "done";
    set((state) => ({
      studyPlans: state.studyPlans.map((plan) => ({
        ...plan,
        tasks: plan.tasks.map((t) =>
          t.id === taskId ? { ...t, status: nextStatus } : t
        ),
      })),
    }));

    try {
      await fetch("/api/pomodoro", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId, status: nextStatus }),
      });
    } catch {
      await get().fetchStudyPlans();
    }
  },

  createManualRevisionCard: async (input) => {
    try {
      const res = await fetch("/api/revision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId: get().activeThreadId,
          ...input,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { card: DbRevisionCard };
        set((state) => ({
          revisionCards: [data.card, ...state.revisionCards],
        }));
      }
    } catch {
      // ignore
    }
  },

  gradeRevisionCard: async (cardId, quality) => {
    try {
      const res = await fetch("/api/revision", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cardId, quality }),
      });
      if (res.ok) {
        const data = (await res.json()) as { card: DbRevisionCard };
        set((state) => ({
          revisionCards: state.revisionCards
            .map((c) => (c.id === cardId ? data.card : c))
            .sort((a, b) => a.next_review_at.localeCompare(b.next_review_at)),
        }));
      }
    } catch {
      // ignore
    }
  },

  deleteRevisionCardItem: async (cardId) => {
    set((state) => ({
      revisionCards: state.revisionCards.filter((c) => c.id !== cardId),
    }));
    try {
      await fetch(`/api/revision?id=${encodeURIComponent(cardId)}`, {
        method: "DELETE",
      });
    } catch {
      await get().fetchRevisionCards();
    }
  },

  applyToolOutputOnce: (toolCallId, toolName, output) => {
    if (!toolCallId || get().processedToolCallIds[toolCallId]) return;

    set((state) => ({
      processedToolCallIds: {
        ...state.processedToolCallIds,
        [toolCallId]: true,
      },
    }));

    const payload = output as Record<string, unknown> | null;
    if (!payload) return;

    if (toolName === "create_study_plan" && payload.plan) {
      haptic.success();
      const createdPlan = payload.plan as StudyPlanWithTasks;
      set((state) => ({
        studyPlans: [
          createdPlan,
          ...state.studyPlans.filter((p) => p.id !== createdPlan.id),
        ],
        rightRailTab: "plans",
      }));
    } else if (toolName === "control_pomodoro_timer") {
      const action = payload.action as string;
      const mode =
        payload.mode === "short_break" || payload.mode === "long_break"
          ? (payload.mode as PomodoroMode)
          : "focus";
      const durationMinutes =
        typeof payload.duration_minutes === "number"
          ? payload.duration_minutes
          : 25;
      const taskTitle =
        typeof payload.task_title === "string" ? payload.task_title : null;
      const sessionId =
        typeof payload.sessionId === "string" ? payload.sessionId : null;

      if (action === "start") {
        haptic.start();
        void get().startPomodoro({
          mode,
          durationMinutes,
          taskTitle,
          sessionId,
          skipApiLog: true,
        });
      } else if (action === "pause") {
        haptic.press();
        get().pausePomodoro();
      } else if (action === "reset") {
        haptic.rigid();
        get().resetPomodoro();
      } else if (action === "switch_mode") {
        haptic.tap();
        get().switchPomodoroMode(mode, durationMinutes);
      }
    } else if (
      (toolName === "schedule_revision_card" || toolName === "log_quiz_result") &&
      payload.card
    ) {
      haptic.success();
      const card = payload.card as DbRevisionCard;
      set((state) => {
        const exists = state.revisionCards.some((c) => c.id === card.id);
        const updatedList = exists
          ? state.revisionCards.map((c) => (c.id === card.id ? card : c))
          : [card, ...state.revisionCards];
        return {
          revisionCards: updatedList.sort((a, b) =>
            a.next_review_at.localeCompare(b.next_review_at)
          ),
          rightRailTab: "revision",
        };
      });
    } else if (toolName === "save_memory_fact") {
      haptic.tap();
      void get().fetchMemoryForChat(get().activeThreadId);
    } else if (toolName === "submit_grade_report" && payload.grade) {
      haptic.success();
      const savedGrade = payload.grade as DbAssignmentGrade;
      set((state) => ({
        assignmentGrades: [
          savedGrade,
          ...state.assignmentGrades.filter((g) => g.id !== savedGrade.id),
        ],
        rightRailTab: "grades",
      }));
    } else if (toolName === "generate_jugaad_cheatsheet" && payload.cheatsheet) {
      haptic.warning();
      const sheet = payload.cheatsheet as JugaadCheatsheet;
      if (typeof sheet.hours_remaining === "number" && sheet.hours_remaining > 0) {
        get().setJugaadCountdown(sheet.hours_remaining, sheet.subject);
      } else if (sheet.subject) {
        set({ jugaadSubject: sheet.subject });
      }
    }
  },

  setRightRailTab: (rightRailTab) => set({ rightRailTab }),

  setActiveRole: (role) => {
    const activeId = get().activeThreadId;
    set((state) => ({
      activeRole: role,
      threads: state.threads.map((t) =>
        t.id === state.activeThreadId
          ? { ...t, role, updatedAt: Date.now() }
          : t
      ),
    }));

    void fetch(`/api/chats/${encodeURIComponent(activeId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active_role: role }),
    }).catch(() => {});
  },

  setPreferredLanguage: (preferredLanguage) => set({ preferredLanguage }),

  fetchAvailableModels: async (searchQuery) => {
    set({ isLoadingModels: true });
    try {
      const {
        fccBaseUrlOverride,
        fccAuthTokenOverride,
        omniBaseUrlOverride,
        omniApiKeyOverride,
      } = get();
      const params = new URLSearchParams();
      if (fccBaseUrlOverride.trim()) {
        params.set("fccUrl", fccBaseUrlOverride.trim());
      }
      if (omniBaseUrlOverride.trim()) {
        params.set("omniUrl", omniBaseUrlOverride.trim());
      }
      if (searchQuery && searchQuery.trim()) {
        params.set("q", searchQuery.trim());
      }
      const qs = params.toString() ? `?${params.toString()}` : "";
      const headers: Record<string, string> = {};
      if (fccAuthTokenOverride.trim()) {
        headers["x-fcc-auth-token"] = fccAuthTokenOverride.trim();
      }
      if (omniApiKeyOverride.trim()) {
        headers["x-omni-api-key"] = omniApiKeyOverride.trim();
      }
      const res = await fetch(`/api/models${qs}`, {
        cache: "no-store",
        headers,
      });
      if (!res.ok) {
        set({ isLoadingModels: false });
        return;
      }
      const data = (await res.json()) as {
        omniReachable?: boolean;
        omniConfigured?: boolean;
        omniHasKey?: boolean;
        omniBaseUrl?: string;
        omniError?: string | null;
        fccReachable?: boolean;
        fccConfigured?: boolean;
        fccBaseUrl?: string;
        totalRemoteModels?: number;
        fccError?: string | null;
        hasDirectProviders?: boolean;
        models?: AvailableModelOption[];
      };
      set({
        omniReachable: Boolean(data.omniReachable),
        omniConfigured: Boolean(data.omniConfigured),
        omniHasKey: Boolean(data.omniHasKey),
        omniBaseUrl: data.omniBaseUrl ?? "",
        omniError: data.omniError ?? null,
        fccReachable: Boolean(data.fccReachable),
        fccConfigured: Boolean(data.fccConfigured),
        fccBaseUrl: data.fccBaseUrl ?? "",
        totalRemoteModels:
          typeof data.totalRemoteModels === "number" ? data.totalRemoteModels : 0,
        fccError: data.fccError ?? null,
        hasDirectProviders: Boolean(data.hasDirectProviders),
        availableModels: Array.isArray(data.models) ? data.models : [],
        isLoadingModels: false,
      });
    } catch {
      set({ isLoadingModels: false });
    }
  },

  setSelectedModel: (modelId) => {
    const clean = modelId.trim() || "google:gemini-2.5-flash";
    haptic.tap();
    persistSelectedModel(clean);
    set({ selectedModel: clean });
  },

  setFccConnection: async (baseUrl, authToken) => {
    const cleanUrl = baseUrl.trim().replace(/\/+$/, "");
    const cleanToken = (authToken ?? get().fccAuthTokenOverride).trim();
    haptic.tap();
    persistFccConnection(cleanUrl, cleanToken);
    set({
      fccBaseUrlOverride: cleanUrl,
      fccAuthTokenOverride: cleanToken,
      fccError: null,
    });
    await get().fetchAvailableModels();
  },

  setOmniConnection: async (baseUrl, apiKey) => {
    const cleanUrl = baseUrl.trim().replace(/\/+$/, "");
    const cleanKey = (apiKey ?? get().omniApiKeyOverride).trim();
    haptic.tap();
    persistOmniConnection(cleanUrl, cleanKey);
    set({
      omniBaseUrlOverride: cleanUrl,
      omniApiKeyOverride: cleanKey,
      omniError: null,
    });
    await get().fetchAvailableModels();
  },

  fetchOpenCodeModels: async (opts) => {
    set({ opencodeLoading: true, opencodeError: null });
    try {
      const params = new URLSearchParams();
      if (opts?.refresh) params.set("refresh", "1");
      if (opts?.query?.trim()) params.set("q", opts.query.trim());
      const qs = params.toString() ? `?${params.toString()}` : "";
      const res = await fetch(`/api/opencode/models${qs}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        set({
          opencodeLoading: false,
          opencodeError: `OpenCode discovery failed (HTTP ${res.status}).`,
        });
        return;
      }
      const data = (await res.json()) as {
        installed?: boolean;
        version?: string | null;
        serviceUrl?: string | null;
        models?: AvailableModelOption[];
        error?: string | null;
      };
      const discovered = Array.isArray(data.models) ? data.models : [];
      const currentConnected = get().opencodeConnectedIds;
      let nextConnected = currentConnected;
      if (nextConnected.length === 0 && discovered.length > 0) {
        const preferred = discovered
          .filter(
            (m) =>
              m.modelId === "opencode/deepseek-v4.1-flash-free" ||
              m.modelId === "opencode/muse-ember-1.1-free" ||
              m.modelId.toLowerCase().includes("deepseek") ||
              m.modelId.toLowerCase().includes("muse")
          )
          .slice(0, 3)
          .map((m) => m.modelId);
        nextConnected =
          preferred.length > 0
            ? preferred
            : discovered.slice(0, 2).map((m) => m.modelId);
      }
      const currentSelected = get().opencodeSelectedModelId;
      const nextSelected =
        currentSelected ||
        nextConnected[0] ||
        discovered[0]?.modelId ||
        "";

      persistOpenCodeLocal(nextConnected, nextSelected);
      set({
        opencodeInstalled: Boolean(data.installed),
        opencodeVersion: data.version ?? null,
        opencodeServiceUrl: data.serviceUrl ?? null,
        opencodeModels: discovered,
        opencodeConnectedIds: nextConnected,
        opencodeSelectedModelId: nextSelected,
        opencodeError: data.error ?? null,
        opencodeLoading: false,
      });
    } catch {
      set({
        opencodeLoading: false,
        opencodeError: "Could not query local OpenCode installation.",
      });
    }
  },

  connectOpenCodeModel: (modelId, activateForChat = true) => {
    const clean = modelId.trim();
    if (!clean) return;
    haptic.success();
    const { opencodeConnectedIds, availableModels } = get();
    const nextConnected = opencodeConnectedIds.includes(clean)
      ? opencodeConnectedIds
      : [clean, ...opencodeConnectedIds];
    const fullOptionId = `opencode:${clean}`;
    const hasInAvailable = availableModels.some((m) => m.id === fullOptionId);
    const nextAvailable = hasInAvailable
      ? availableModels
      : [
          ...availableModels,
          {
            id: fullOptionId,
            label: `OpenCode · ${clean}`,
            provider: "opencode" as const,
            modelId: clean,
          },
        ];

    persistOpenCodeLocal(nextConnected, clean);
    if (activateForChat) {
      persistSelectedModel(fullOptionId);
    }
    set({
      opencodeConnectedIds: nextConnected,
      opencodeSelectedModelId: clean,
      availableModels: nextAvailable,
      ...(activateForChat ? { selectedModel: fullOptionId } : {}),
    });
  },

  disconnectOpenCodeModel: (modelId) => {
    const clean = modelId.trim();
    if (!clean) return;
    haptic.tap();
    const { opencodeConnectedIds, opencodeSelectedModelId, selectedModel } =
      get();
    const nextConnected = opencodeConnectedIds.filter((id) => id !== clean);
    const nextSelected =
      opencodeSelectedModelId === clean
        ? nextConnected[0] ?? ""
        : opencodeSelectedModelId;
    persistOpenCodeLocal(nextConnected, nextSelected);
    const fullOptionId = `opencode:${clean}`;
    const resetMainModel = selectedModel === fullOptionId;
    if (resetMainModel) {
      persistSelectedModel("google:gemini-2.5-flash");
    }
    set({
      opencodeConnectedIds: nextConnected,
      opencodeSelectedModelId: nextSelected,
      ...(resetMainModel ? { selectedModel: "google:gemini-2.5-flash" } : {}),
    });
  },

  setOpenCodeSelectedModel: (modelId, activateForChat = true) => {
    const clean = modelId.trim();
    if (!clean) return;
    haptic.tap();
    const { opencodeConnectedIds } = get();
    const nextConnected = opencodeConnectedIds.includes(clean)
      ? opencodeConnectedIds
      : [clean, ...opencodeConnectedIds];
    persistOpenCodeLocal(nextConnected, clean);
    const fullOptionId = `opencode:${clean}`;
    if (activateForChat) {
      persistSelectedModel(fullOptionId);
    }
    set({
      opencodeConnectedIds: nextConnected,
      opencodeSelectedModelId: clean,
      ...(activateForChat ? { selectedModel: fullOptionId } : {}),
    });
  },

  setLastRoutingInfo: ({ providerUsed, modelUsed, fallbackUsed }) =>
    set({
      lastProviderUsed: providerUsed,
      lastModelUsed: modelUsed,
      lastFallbackUsed: fallbackUsed,
    }),

  createThread: async (role) => {
    const targetRole = role ?? get().activeRole;
    const id = makeUuid();
    const optimistic: LocalStudyThread = {
      id,
      title: "New Study Session",
      role: targetRole,
      messages: [],
      loadedFromDb: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    saveLastActiveChatId(id);
    set((state) => ({
      threads: [optimistic, ...state.threads],
      activeThreadId: id,
      activeRole: targetRole,
      ttftMs: null,
      chatFacts: [],
      mobileLeftOpen: false,
    }));

    try {
      await fetch("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, active_role: targetRole }),
      });
      await get().fetchMemoryForChat(id);
    } catch {
      // ignore
    }
    return id;
  },

  selectThread: async (threadId) => {
    const target = get().threads.find((t) => t.id === threadId);
    if (!target) return;

    saveLastActiveChatId(target.id);
    set({
      activeThreadId: target.id,
      activeRole: target.role,
      mobileLeftOpen: false,
    });

    const memoryPromise = get().fetchMemoryForChat(target.id);

    if (!target.loadedFromDb) {
      try {
        const res = await fetch(`/api/chats/${encodeURIComponent(target.id)}`);
        if (res.ok) {
          const data = (await res.json()) as {
            chat: DbChat;
            messages: DbMessage[];
          };
          const msgs = dbMessagesToUiMessages(data.messages ?? []);
          set((state) => ({
            threads: state.threads.map((t) =>
              t.id === target.id
                ? {
                    ...t,
                    title: data.chat.title,
                    messages: msgs,
                    loadedFromDb: true,
                  }
                : t
            ),
          }));
        }
      } catch {
        // ignore
      }
    }

    await memoryPromise;
  },

  deleteThread: async (threadId) => {
    const remaining = get().threads.filter((t) => t.id !== threadId);

    void fetch(`/api/chats/${encodeURIComponent(threadId)}`, {
      method: "DELETE",
    }).catch(() => {});

    if (remaining.length === 0) {
      await get().createThread(get().activeRole);
      return;
    }

    const nextActive =
      get().activeThreadId === threadId
        ? remaining[0]
        : remaining.find((t) => t.id === get().activeThreadId) ?? remaining[0];

    saveLastActiveChatId(nextActive.id);
    set({
      threads: remaining,
      activeThreadId: nextActive.id,
      activeRole: nextActive.role,
    });
    await get().selectThread(nextActive.id);
  },

  setThreadMessages: (threadId, messages) =>
    set((state) => ({
      threads: state.threads.map((t) =>
        t.id === threadId
          ? {
              ...t,
              messages,
              title: deriveThreadTitle(messages, t.title),
              updatedAt: Date.now(),
            }
          : t
      ),
    })),

  setTtftMs: (ttftMs) => set({ ttftMs }),

  toggleMemoryDrawer: () =>
    set((state) => ({
      memoryDrawerOpen: !state.memoryDrawerOpen,
      mobileRightOpen: !state.mobileRightOpen,
    })),

  setMobileLeftOpen: (mobileLeftOpen) => set({ mobileLeftOpen }),
  setMobileRightOpen: (mobileRightOpen) => set({ mobileRightOpen }),
}));
