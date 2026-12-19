import { invalidateHotChatCache, setHotChatCache } from "@/lib/db/redis";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import type {
  DbAssignmentGrade,
  DbChat,
  DbMemoryFact,
  DbMessage,
  DbPomodoroSession,
  DbRevisionCard,
  DbStudyPlan,
  DbStudyTask,
  DbUser,
  GradeCriterion,
  HotChatCache,
  MemoryCategory,
  PomodoroMode,
  StudyPlanWithTasks,
  TaskPriority,
  TaskStatus,
} from "@/lib/db/types";
import { calculateSm2 } from "@/lib/study/sm2";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

interface LocalFallbackDb {
  users: Map<string, DbUser>;
  chats: Map<string, DbChat>;
  messages: Map<string, DbMessage[]>;
  memoryFacts: Map<string, DbMemoryFact & { embedding?: number[] | null }>;
  studyPlans: Map<string, DbStudyPlan>;
  studyTasks: Map<string, DbStudyTask>;
  pomodoroSessions: Map<string, DbPomodoroSession>;
  revisionCards: Map<string, DbRevisionCard>;
  assignmentGrades: Map<string, DbAssignmentGrade>;
}

const globalForDb = globalThis as typeof globalThis & {
  __brutalStudyLocalDb?: LocalFallbackDb;
};

function getLocalDb(): LocalFallbackDb {
  if (!globalForDb.__brutalStudyLocalDb) {
    globalForDb.__brutalStudyLocalDb = {
      users: new Map(),
      chats: new Map(),
      messages: new Map(),
      memoryFacts: new Map(),
      studyPlans: new Map(),
      studyTasks: new Map(),
      pomodoroSessions: new Map(),
      revisionCards: new Map(),
      assignmentGrades: new Map(),
    };
  }
  const db = globalForDb.__brutalStudyLocalDb;
  if (!db.studyPlans) db.studyPlans = new Map();
  if (!db.studyTasks) db.studyTasks = new Map();
  if (!db.pomodoroSessions) db.pomodoroSessions = new Map();
  if (!db.revisionCards) db.revisionCards = new Map();
  if (!db.assignmentGrades) db.assignmentGrades = new Map();
  return db;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export async function ensureUserExists(userId: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    await supabase
      .from("users")
      .upsert(
        { id: userId, display_name: "Student" },
        { onConflict: "id", ignoreDuplicates: true }
      );
    return;
  }

  const db = getLocalDb();
  if (!db.users.has(userId)) {
    const now = new Date().toISOString();
    db.users.set(userId, {
      id: userId,
      email: null,
      display_name: "Student",
      preferred_language: "en-IN",
      learning_style: "step-by-step",
      streak_days: 0,
      total_focus_minutes: 0,
      created_at: now,
      updated_at: now,
    });
  }
}

export async function listChats(userId: string): Promise<DbChat[]> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("chats")
      .select("*")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as DbChat[];
  }

  const db = getLocalDb();
  return Array.from(db.chats.values())
    .filter((c) => c.user_id === userId)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export async function createChat(
  userId: string,
  input: {
    id?: string;
    title?: string;
    active_role?: string;
    subject?: string | null;
  } = {}
): Promise<DbChat> {
  const chatId = isUuid(input.id) ? input.id : crypto.randomUUID();
  const now = new Date().toISOString();
  const title = input.title?.trim() || "New Study Session";
  const activeRole = input.active_role || "doubt_solver";

  const supabase = getSupabaseAdmin();
  if (supabase) {
    await ensureUserExists(userId);
    const { data, error } = await supabase
      .from("chats")
      .insert({
        id: chatId,
        user_id: userId,
        title,
        subject: input.subject ?? null,
        active_role: activeRole,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return data as DbChat;
  }

  await ensureUserExists(userId);
  const db = getLocalDb();
  const chat: DbChat = {
    id: chatId,
    user_id: userId,
    title,
    subject: input.subject ?? null,
    active_role: activeRole,
    rolling_summary: null,
    last_summarized_at: null,
    created_at: now,
    updated_at: now,
  };
  db.chats.set(chatId, chat);
  db.messages.set(chatId, []);
  return chat;
}

export async function getOrCreateChat(
  userId: string,
  chatId: string,
  activeRole: string
): Promise<DbChat> {
  const existing = await getChat(userId, chatId);
  if (existing) return existing;
  return createChat(userId, { id: chatId, active_role: activeRole });
}

export async function getChat(
  userId: string,
  chatId: string
): Promise<DbChat | null> {
  if (!isUuid(chatId)) return null;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("chats")
      .select("*")
      .eq("id", chatId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as DbChat | null) ?? null;
  }

  const db = getLocalDb();
  const chat = db.chats.get(chatId);
  if (!chat || chat.user_id !== userId) return null;
  return chat;
}

export async function getChatWithMessages(
  userId: string,
  chatId: string
): Promise<{ chat: DbChat; messages: DbMessage[] } | null> {
  const chat = await getChat(userId, chatId);
  if (!chat) return null;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("chat_id", chatId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return { chat, messages: (data ?? []) as DbMessage[] };
  }

  const db = getLocalDb();
  return {
    chat,
    messages: [...(db.messages.get(chatId) ?? [])],
  };
}

export async function updateChat(
  userId: string,
  chatId: string,
  patch: Partial<
    Pick<DbChat, "title" | "active_role" | "rolling_summary" | "last_summarized_at">
  >
): Promise<DbChat | null> {
  if (!isUuid(chatId)) return null;
  const now = new Date().toISOString();

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("chats")
      .update({ ...patch, updated_at: now })
      .eq("id", chatId)
      .eq("user_id", userId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as DbChat | null) ?? null;
  }

  const db = getLocalDb();
  const existing = db.chats.get(chatId);
  if (!existing || existing.user_id !== userId) return null;
  const updated: DbChat = { ...existing, ...patch, updated_at: now };
  db.chats.set(chatId, updated);
  return updated;
}

export async function deleteChat(
  userId: string,
  chatId: string
): Promise<boolean> {
  if (!isUuid(chatId)) return false;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error } = await supabase
      .from("chats")
      .delete()
      .eq("id", chatId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    await invalidateHotChatCache(chatId);
    return true;
  }

  const db = getLocalDb();
  const existing = db.chats.get(chatId);
  if (!existing || existing.user_id !== userId) return false;
  db.chats.delete(chatId);
  db.messages.delete(chatId);
  for (const [factId, fact] of db.memoryFacts.entries()) {
    if (fact.chat_id === chatId) {
      db.memoryFacts.set(factId, { ...fact, chat_id: null });
    }
  }
  await invalidateHotChatCache(chatId);
  return true;
}

export async function truncateChatMessages(
  userId: string,
  chatId: string,
  keepCount: number
): Promise<boolean> {
  if (!isUuid(chatId) || keepCount < 0) return false;
  const chat = await getChat(userId, chatId);
  if (!chat) return false;

  const safeKeep = Math.max(0, Math.floor(keepCount));
  const now = new Date().toISOString();

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("messages")
      .select("id")
      .eq("chat_id", chatId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);

    const toDelete = (data ?? [])
      .slice(safeKeep)
      .map((row) => (row as { id: string }).id);
    if (toDelete.length > 0) {
      const { error: delErr } = await supabase
        .from("messages")
        .delete()
        .in("id", toDelete);
      if (delErr) throw new Error(delErr.message);
    }
    await supabase
      .from("chats")
      .update({ updated_at: now })
      .eq("id", chatId);
    await invalidateHotChatCache(chatId);
    return true;
  }

  const db = getLocalDb();
  const existing = db.messages.get(chatId) ?? [];
  db.messages.set(chatId, existing.slice(0, safeKeep));
  db.chats.set(chatId, { ...chat, updated_at: now });
  await invalidateHotChatCache(chatId);
  return true;
}

export async function appendMessages(
  chatId: string,
  rows: Array<{
    sender: "user" | "assistant" | "system";
    role_used: string;
    content: string;
    latency_ms?: number | null;
  }>
): Promise<void> {
  if (!isUuid(chatId) || rows.length === 0) return;
  const now = new Date().toISOString();

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const payload = rows.map((r) => ({
      chat_id: chatId,
      sender: r.sender,
      role_used: r.role_used,
      content: r.content,
      latency_ms: r.latency_ms ?? null,
    }));
    const { error } = await supabase.from("messages").insert(payload);
    if (error) throw new Error(error.message);
    await supabase
      .from("chats")
      .update({ updated_at: now })
      .eq("id", chatId);
    return;
  }

  const db = getLocalDb();
  const list = db.messages.get(chatId) ?? [];
  rows.forEach((r, idx) => {
    const ts = new Date(Date.now() + idx).toISOString();
    list.push({
      id: crypto.randomUUID(),
      chat_id: chatId,
      sender: r.sender,
      role_used: r.role_used,
      content: r.content,
      tool_calls: [],
      latency_ms: r.latency_ms ?? null,
      created_at: ts,
    });
  });
  db.messages.set(chatId, list);
  const chat = db.chats.get(chatId);
  if (chat) {
    db.chats.set(chatId, { ...chat, updated_at: now });
  }
}

export async function getRecentMessages(
  chatId: string,
  limit = 12
): Promise<DbMessage[]> {
  if (!isUuid(chatId)) return [];

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("chat_id", chatId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    return ((data ?? []) as DbMessage[]).reverse();
  }

  const db = getLocalDb();
  const list = db.messages.get(chatId) ?? [];
  return list.slice(-limit);
}

export async function getMessageCount(chatId: string): Promise<number> {
  if (!isUuid(chatId)) return 0;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { count, error } = await supabase
      .from("messages")
      .select("*", { count: "exact", head: true })
      .eq("chat_id", chatId);
    if (error) throw new Error(error.message);
    return count ?? 0;
  }

  const db = getLocalDb();
  return (db.messages.get(chatId) ?? []).length;
}

export async function listMemoryFacts(
  userId: string,
  chatId?: string | null
): Promise<{ chatFacts: DbMemoryFact[]; globalFacts: DbMemoryFact[] }> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const [chatRes, globalRes] = await Promise.all([
      isUuid(chatId)
        ? supabase
            .from("memory_facts")
            .select(
              "id, user_id, chat_id, category, topic, fact_text, confidence, created_at, updated_at"
            )
            .eq("user_id", userId)
            .eq("chat_id", chatId)
            .order("updated_at", { ascending: false })
            .limit(15)
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from("memory_facts")
        .select(
          "id, user_id, chat_id, category, topic, fact_text, confidence, created_at, updated_at"
        )
        .eq("user_id", userId)
        .is("chat_id", null)
        .order("updated_at", { ascending: false })
        .limit(20),
    ]);

    if (chatRes.error) throw new Error(chatRes.error.message);
    if (globalRes.error) throw new Error(globalRes.error.message);

    return {
      chatFacts: (chatRes.data ?? []) as DbMemoryFact[],
      globalFacts: (globalRes.data ?? []) as DbMemoryFact[],
    };
  }

  const db = getLocalDb();
  const all = Array.from(db.memoryFacts.values())
    .filter((f) => f.user_id === userId)
    .map(({ embedding: _ignored, ...rest }) => rest)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  return {
    chatFacts: isUuid(chatId)
      ? all.filter((f) => f.chat_id === chatId).slice(0, 15)
      : [],
    globalFacts: all.filter((f) => f.chat_id === null).slice(0, 20),
  };
}

export async function upsertMemoryFact(input: {
  userId: string;
  chatId: string | null;
  category: MemoryCategory;
  topic: string;
  factText: string;
  confidence?: number;
  embedding?: number[] | null;
}): Promise<DbMemoryFact> {
  const now = new Date().toISOString();
  const normalizedTopic = input.topic.trim();
  const normalizedFact = input.factText.trim();
  const targetChatId = isUuid(input.chatId) ? input.chatId : null;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    let query = supabase
      .from("memory_facts")
      .select("id")
      .eq("user_id", input.userId)
      .eq("category", input.category)
      .ilike("topic", normalizedTopic);

    query = targetChatId
      ? query.eq("chat_id", targetChatId)
      : query.is("chat_id", null);

    const { data: existing } = await query.maybeSingle();

    if (existing?.id) {
      const updatePayload: Record<string, unknown> = {
        fact_text: normalizedFact,
        confidence: input.confidence ?? 0.85,
        updated_at: now,
      };
      if (input.embedding) {
        updatePayload.embedding = input.embedding;
      }
      const { data, error } = await supabase
        .from("memory_facts")
        .update(updatePayload)
        .eq("id", existing.id)
        .select(
          "id, user_id, chat_id, category, topic, fact_text, confidence, created_at, updated_at"
        )
        .single();
      if (error) throw new Error(error.message);
      return data as DbMemoryFact;
    }

    const { data, error } = await supabase
      .from("memory_facts")
      .insert({
        user_id: input.userId,
        chat_id: targetChatId,
        category: input.category,
        topic: normalizedTopic,
        fact_text: normalizedFact,
        confidence: input.confidence ?? 0.85,
        embedding: input.embedding ?? null,
      })
      .select(
        "id, user_id, chat_id, category, topic, fact_text, confidence, created_at, updated_at"
      )
      .single();
    if (error) throw new Error(error.message);
    return data as DbMemoryFact;
  }

  const db = getLocalDb();
  for (const [id, fact] of db.memoryFacts.entries()) {
    if (
      fact.user_id === input.userId &&
      fact.chat_id === targetChatId &&
      fact.category === input.category &&
      fact.topic.toLowerCase() === normalizedTopic.toLowerCase()
    ) {
      const updated = {
        ...fact,
        fact_text: normalizedFact,
        confidence: input.confidence ?? 0.85,
        embedding: input.embedding ?? fact.embedding ?? null,
        updated_at: now,
      };
      db.memoryFacts.set(id, updated);
      const { embedding: _ignored, ...clean } = updated;
      return clean;
    }
  }

  const id = crypto.randomUUID();
  const created = {
    id,
    user_id: input.userId,
    chat_id: targetChatId,
    category: input.category,
    topic: normalizedTopic,
    fact_text: normalizedFact,
    confidence: input.confidence ?? 0.85,
    embedding: input.embedding ?? null,
    created_at: now,
    updated_at: now,
  };
  db.memoryFacts.set(id, created);
  const { embedding: _ignored, ...clean } = created;
  return clean;
}

export async function deleteMemoryFact(
  userId: string,
  factId: string
): Promise<{ deleted: boolean; chatId: string | null }> {
  if (!isUuid(factId)) return { deleted: false, chatId: null };

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data: existing } = await supabase
      .from("memory_facts")
      .select("id, chat_id")
      .eq("id", factId)
      .eq("user_id", userId)
      .maybeSingle();

    if (!existing) return { deleted: false, chatId: null };

    const { error } = await supabase
      .from("memory_facts")
      .delete()
      .eq("id", factId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);

    if (existing.chat_id) {
      await invalidateHotChatCache(existing.chat_id);
    }
    return { deleted: true, chatId: existing.chat_id ?? null };
  }

  const db = getLocalDb();
  const existing = db.memoryFacts.get(factId);
  if (!existing || existing.user_id !== userId) {
    return { deleted: false, chatId: null };
  }
  db.memoryFacts.delete(factId);
  if (existing.chat_id) {
    await invalidateHotChatCache(existing.chat_id);
  }
  return { deleted: true, chatId: existing.chat_id };
}

export async function searchGlobalMemoryFacts(
  userId: string,
  queryEmbedding: number[],
  options: { limit?: number; threshold?: number } = {}
): Promise<DbMemoryFact[]> {
  const limit = options.limit ?? 5;
  const threshold = options.threshold ?? 0.72;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase.rpc("match_memory_facts", {
      query_embedding: queryEmbedding,
      match_user_id: userId,
      match_threshold: threshold,
      match_count: limit,
    });
    if (error) {
      // Fallback to recent global facts if RPC or pgvector index isn't ready
      const { globalFacts } = await listMemoryFacts(userId, null);
      return globalFacts.slice(0, limit);
    }
    return (data ?? []) as DbMemoryFact[];
  }

  const db = getLocalDb();
  const scored: DbMemoryFact[] = [];
  for (const fact of db.memoryFacts.values()) {
    if (fact.user_id !== userId || fact.chat_id !== null) continue;
    if (!fact.embedding) continue;
    const sim = cosineSimilarity(queryEmbedding, fact.embedding);
    if (sim >= threshold) {
      const { embedding: _ignored, ...clean } = fact;
      scored.push({ ...clean, similarity: sim });
    }
  }
  return scored
    .sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0))
    .slice(0, limit);
}

export async function refreshHotChatCache(
  userId: string,
  chatId: string
): Promise<HotChatCache | null> {
  if (!isUuid(chatId)) return null;

  const [chat, recentMessages, facts] = await Promise.all([
    getChat(userId, chatId),
    getRecentMessages(chatId, 12),
    listMemoryFacts(userId, chatId),
  ]);

  if (!chat) return null;

  const payload: HotChatCache = {
    rolling_summary: chat.rolling_summary,
    recent_messages: recentMessages.map((m) => ({
      id: m.id,
      sender: m.sender,
      role_used: m.role_used,
      content: m.content,
      created_at: m.created_at,
    })),
    chat_memory_facts: facts.chatFacts.slice(0, 10),
    updated_at: new Date().toISOString(),
  };

  await setHotChatCache(chatId, payload);
  return payload;
}

// ============================================================
// Phase 3: Study Plans, Pomodoro Sessions & SM-2 Revision Cards
// ============================================================

export async function createStudyPlanWithTasks(
  userId: string,
  chatId: string | null,
  input: {
    title: string;
    exam_date?: string | null;
    daily_hours: number;
    tasks: Array<{
      title: string;
      topic: string;
      estimated_pomodoros: number;
      priority: TaskPriority;
    }>;
  }
): Promise<StudyPlanWithTasks> {
  const targetChatId = isUuid(chatId) ? chatId : null;
  const now = new Date().toISOString();

  let parsedExamDate: string | null = null;
  if (input.exam_date) {
    const d = new Date(input.exam_date);
    if (!Number.isNaN(d.getTime())) {
      parsedExamDate = d.toISOString();
    }
  }

  const supabase = getSupabaseAdmin();
  if (supabase) {
    await ensureUserExists(userId);
    const { data: plan, error: planError } = await supabase
      .from("study_plans")
      .insert({
        user_id: userId,
        chat_id: targetChatId,
        title: input.title.trim(),
        exam_date: parsedExamDate,
        daily_hours: input.daily_hours,
      })
      .select("*")
      .single();

    if (planError) throw new Error(planError.message);

    const taskPayloads = input.tasks.map((t) => ({
      plan_id: plan.id,
      title: t.title.trim(),
      topic: t.topic.trim(),
      estimated_pomodoros: t.estimated_pomodoros,
      completed_pomodoros: 0,
      priority: t.priority,
      status: "todo" as const,
    }));

    const { data: tasks, error: taskError } = await supabase
      .from("study_tasks")
      .insert(taskPayloads)
      .select("*");

    if (taskError) throw new Error(taskError.message);

    return {
      ...(plan as DbStudyPlan),
      tasks: (tasks ?? []) as DbStudyTask[],
    };
  }

  await ensureUserExists(userId);
  const db = getLocalDb();
  const planId = crypto.randomUUID();
  const plan: DbStudyPlan = {
    id: planId,
    user_id: userId,
    chat_id: targetChatId,
    title: input.title.trim(),
    exam_date: parsedExamDate,
    daily_hours: input.daily_hours,
    created_at: now,
  };
  db.studyPlans.set(planId, plan);

  const createdTasks: DbStudyTask[] = input.tasks.map((t, idx) => {
    const task: DbStudyTask = {
      id: crypto.randomUUID(),
      plan_id: planId,
      title: t.title.trim(),
      topic: t.topic.trim(),
      estimated_pomodoros: t.estimated_pomodoros,
      completed_pomodoros: 0,
      priority: t.priority,
      status: "todo",
      due_at: parsedExamDate,
      created_at: new Date(Date.now() + idx).toISOString(),
    };
    db.studyTasks.set(task.id, task);
    return task;
  });

  return { ...plan, tasks: createdTasks };
}

export async function listStudyPlansWithTasks(
  userId: string
): Promise<StudyPlanWithTasks[]> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data: plans, error: planErr } = await supabase
      .from("study_plans")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(10);

    if (planErr) throw new Error(planErr.message);
    const planRows = (plans ?? []) as DbStudyPlan[];
    if (planRows.length === 0) return [];

    const planIds = planRows.map((p) => p.id);
    const { data: tasks, error: taskErr } = await supabase
      .from("study_tasks")
      .select("*")
      .in("plan_id", planIds)
      .order("created_at", { ascending: true });

    if (taskErr) throw new Error(taskErr.message);
    const tasksByPlan = new Map<string, DbStudyTask[]>();
    for (const task of (tasks ?? []) as DbStudyTask[]) {
      const list = tasksByPlan.get(task.plan_id) ?? [];
      list.push(task);
      tasksByPlan.set(task.plan_id, list);
    }

    return planRows.map((p) => ({
      ...p,
      tasks: tasksByPlan.get(p.id) ?? [],
    }));
  }

  const db = getLocalDb();
  const plans = Array.from(db.studyPlans.values())
    .filter((p) => p.user_id === userId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 10);

  return plans.map((plan) => ({
    ...plan,
    tasks: Array.from(db.studyTasks.values())
      .filter((t) => t.plan_id === plan.id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at)),
  }));
}

export async function updateStudyTask(
  userId: string,
  taskId: string,
  patch: { status?: TaskStatus; completed_pomodoros?: number }
): Promise<DbStudyTask | null> {
  if (!isUuid(taskId)) return null;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data: task } = await supabase
      .from("study_tasks")
      .select("*, study_plans!inner(user_id)")
      .eq("id", taskId)
      .eq("study_plans.user_id", userId)
      .maybeSingle();

    if (!task) return null;

    const { data: updated, error } = await supabase
      .from("study_tasks")
      .update(patch)
      .eq("id", taskId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    return updated as DbStudyTask;
  }

  const db = getLocalDb();
  const task = db.studyTasks.get(taskId);
  if (!task) return null;
  const plan = db.studyPlans.get(task.plan_id);
  if (!plan || plan.user_id !== userId) return null;
  const updated: DbStudyTask = { ...task, ...patch };
  db.studyTasks.set(taskId, updated);
  return updated;
}

export async function recordPomodoroSession(
  userId: string,
  input: {
    sessionId?: string | null;
    taskId?: string | null;
    mode: PomodoroMode;
    durationMinutes: number;
    completed: boolean;
  }
): Promise<DbPomodoroSession> {
  const now = new Date().toISOString();
  const targetTaskId = isUuid(input.taskId) ? input.taskId : null;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    await ensureUserExists(userId);
    if (isUuid(input.sessionId)) {
      const { data, error } = await supabase
        .from("pomodoro_sessions")
        .update({
          completed: input.completed,
          ended_at: input.completed ? now : null,
        })
        .eq("id", input.sessionId)
        .eq("user_id", userId)
        .select("*")
        .maybeSingle();

      if (!error && data) {
        if (input.completed && targetTaskId) {
          const { data: t } = await supabase
            .from("study_tasks")
            .select("completed_pomodoros, estimated_pomodoros")
            .eq("id", targetTaskId)
            .maybeSingle();
          if (t) {
            const nextCount = (t.completed_pomodoros ?? 0) + 1;
            await supabase
              .from("study_tasks")
              .update({
                completed_pomodoros: nextCount,
                status:
                  nextCount >= (t.estimated_pomodoros ?? 1)
                    ? "done"
                    : "in_progress",
              })
              .eq("id", targetTaskId);
          }
        }
        return data as DbPomodoroSession;
      }
    }

    const { data, error } = await supabase
      .from("pomodoro_sessions")
      .insert({
        user_id: userId,
        task_id: targetTaskId,
        mode: input.mode,
        duration_minutes: input.durationMinutes,
        completed: input.completed,
        started_at: now,
        ended_at: input.completed ? now : null,
      })
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    return data as DbPomodoroSession;
  }

  await ensureUserExists(userId);
  const db = getLocalDb();

  if (isUuid(input.sessionId) && db.pomodoroSessions.has(input.sessionId)) {
    const existing = db.pomodoroSessions.get(input.sessionId)!;
    if (existing.user_id === userId) {
      const updated: DbPomodoroSession = {
        ...existing,
        completed: input.completed,
        ended_at: input.completed ? now : existing.ended_at,
      };
      db.pomodoroSessions.set(updated.id, updated);

      if (input.completed && targetTaskId) {
        const task = db.studyTasks.get(targetTaskId);
        if (task) {
          const nextCount = task.completed_pomodoros + 1;
          db.studyTasks.set(task.id, {
            ...task,
            completed_pomodoros: nextCount,
            status:
              nextCount >= task.estimated_pomodoros ? "done" : "in_progress",
          });
        }
      }
      return updated;
    }
  }

  const created: DbPomodoroSession = {
    id: crypto.randomUUID(),
    user_id: userId,
    task_id: targetTaskId,
    mode: input.mode,
    duration_minutes: input.durationMinutes,
    completed: input.completed,
    started_at: now,
    ended_at: input.completed ? now : null,
  };
  db.pomodoroSessions.set(created.id, created);
  return created;
}

export async function listPomodoroSessions(
  userId: string,
  limit = 10
): Promise<DbPomodoroSession[]> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("pomodoro_sessions")
      .select("*")
      .eq("user_id", userId)
      .order("started_at", { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    return (data ?? []) as DbPomodoroSession[];
  }

  const db = getLocalDb();
  return Array.from(db.pomodoroSessions.values())
    .filter((s) => s.user_id === userId)
    .sort((a, b) => b.started_at.localeCompare(a.started_at))
    .slice(0, limit);
}

export async function listRevisionCards(
  userId: string
): Promise<DbRevisionCard[]> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("revision_cards")
      .select("*")
      .eq("user_id", userId)
      .order("next_review_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as DbRevisionCard[];
  }

  const db = getLocalDb();
  return Array.from(db.revisionCards.values())
    .filter((c) => c.user_id === userId)
    .sort((a, b) => a.next_review_at.localeCompare(b.next_review_at));
}

export async function createRevisionCard(
  userId: string,
  chatId: string | null,
  input: {
    topic: string;
    front_question: string;
    back_answer: string;
  }
): Promise<DbRevisionCard> {
  const targetChatId = isUuid(chatId) ? chatId : null;
  const now = new Date().toISOString();

  const supabase = getSupabaseAdmin();
  if (supabase) {
    await ensureUserExists(userId);
    const { data, error } = await supabase
      .from("revision_cards")
      .insert({
        user_id: userId,
        chat_id: targetChatId,
        topic: input.topic.trim(),
        front_question: input.front_question.trim(),
        back_answer: input.back_answer.trim(),
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return data as DbRevisionCard;
  }

  await ensureUserExists(userId);
  const db = getLocalDb();
  const card: DbRevisionCard = {
    id: crypto.randomUUID(),
    user_id: userId,
    chat_id: targetChatId,
    topic: input.topic.trim(),
    front_question: input.front_question.trim(),
    back_answer: input.back_answer.trim(),
    easiness_factor: 2.5,
    interval_days: 1,
    repetitions: 0,
    next_review_at: now,
    created_at: now,
  };
  db.revisionCards.set(card.id, card);
  return card;
}

export async function reviewRevisionCard(
  userId: string,
  cardId: string,
  quality: number
): Promise<DbRevisionCard | null> {
  if (!isUuid(cardId)) return null;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data: existing, error: fetchErr } = await supabase
      .from("revision_cards")
      .select("*")
      .eq("id", cardId)
      .eq("user_id", userId)
      .maybeSingle();

    if (fetchErr) throw new Error(fetchErr.message);
    if (!existing) return null;

    const card = existing as DbRevisionCard;
    const sm2 = calculateSm2({
      quality,
      repetitions: card.repetitions,
      intervalDays: card.interval_days,
      easinessFactor: card.easiness_factor,
    });

    const { data: updated, error: updateErr } = await supabase
      .from("revision_cards")
      .update({
        easiness_factor: sm2.easinessFactor,
        interval_days: sm2.intervalDays,
        repetitions: sm2.repetitions,
        next_review_at: sm2.nextReviewAt,
      })
      .eq("id", cardId)
      .eq("user_id", userId)
      .select("*")
      .single();

    if (updateErr) throw new Error(updateErr.message);
    return updated as DbRevisionCard;
  }

  const db = getLocalDb();
  const card = db.revisionCards.get(cardId);
  if (!card || card.user_id !== userId) return null;

  const sm2 = calculateSm2({
    quality,
    repetitions: card.repetitions,
    intervalDays: card.interval_days,
    easinessFactor: card.easiness_factor,
  });

  const updated: DbRevisionCard = {
    ...card,
    easiness_factor: sm2.easinessFactor,
    interval_days: sm2.intervalDays,
    repetitions: sm2.repetitions,
    next_review_at: sm2.nextReviewAt,
  };
  db.revisionCards.set(cardId, updated);
  return updated;
}

export async function deleteRevisionCard(
  userId: string,
  cardId: string
): Promise<boolean> {
  if (!isUuid(cardId)) return false;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error } = await supabase
      .from("revision_cards")
      .delete()
      .eq("id", cardId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return true;
  }

  const db = getLocalDb();
  const existing = db.revisionCards.get(cardId);
  if (!existing || existing.user_id !== userId) return false;
  db.revisionCards.delete(cardId);
  return true;
}

// ============================================================
// Phase 4: Assignment Grades
// ============================================================

export async function createAssignmentGrade(
  userId: string,
  chatId: string | null,
  input: {
    title: string;
    submission_text: string;
    rubric_text?: string | null;
    total_score: number;
    max_score: number;
    criteria_breakdown: GradeCriterion[];
    strengths: string[];
    improvements: string[];
  }
): Promise<DbAssignmentGrade> {
  const targetChatId = isUuid(chatId) ? chatId : null;
  const now = new Date().toISOString();
  const safeSubmission =
    input.submission_text.trim() || "(Submitted via chat prompt)";

  const supabase = getSupabaseAdmin();
  if (supabase) {
    await ensureUserExists(userId);
    const { data, error } = await supabase
      .from("assignment_grades")
      .insert({
        user_id: userId,
        chat_id: targetChatId,
        title: input.title.trim(),
        submission_text: safeSubmission,
        rubric_text: input.rubric_text?.trim() || null,
        total_score: input.total_score,
        max_score: input.max_score,
        criteria_breakdown: input.criteria_breakdown,
        strengths: input.strengths,
        improvements: input.improvements,
      })
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    return {
      ...(data as DbAssignmentGrade),
      total_score: Number(data.total_score),
      max_score: Number(data.max_score),
    };
  }

  await ensureUserExists(userId);
  const db = getLocalDb();
  const grade: DbAssignmentGrade = {
    id: crypto.randomUUID(),
    user_id: userId,
    chat_id: targetChatId,
    title: input.title.trim(),
    submission_text: safeSubmission,
    rubric_text: input.rubric_text?.trim() || null,
    total_score: input.total_score,
    max_score: input.max_score,
    criteria_breakdown: input.criteria_breakdown,
    strengths: input.strengths,
    improvements: input.improvements,
    created_at: now,
  };
  db.assignmentGrades.set(grade.id, grade);
  return grade;
}

export async function listAssignmentGrades(
  userId: string,
  limit = 15
): Promise<DbAssignmentGrade[]> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("assignment_grades")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    return ((data ?? []) as DbAssignmentGrade[]).map((row) => ({
      ...row,
      total_score: Number(row.total_score),
      max_score: Number(row.max_score),
    }));
  }

  const db = getLocalDb();
  return Array.from(db.assignmentGrades.values())
    .filter((g) => g.user_id === userId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, limit);
}
