import { google } from "@ai-sdk/google";
import { embed } from "ai";
import { getHotChatCache, setHotChatCache } from "@/lib/db/redis";
import {
  getChat,
  getRecentMessages,
  isUuid,
  listMemoryFacts,
  searchGlobalMemoryFacts,
} from "@/lib/db/repository";
import type { DbMemoryFact, HotChatCache } from "@/lib/db/types";

export interface AssembledMemoryContext {
  chatMemorySummary: string;
  chatMemoryFacts: string;
  globalStudentFacts: string;
  hotMessages: HotChatCache["recent_messages"];
  cacheHit: boolean;
  assemblyLatencyMs: number;
}

function formatFactsList(facts: DbMemoryFact[], maxItems: number): string {
  if (facts.length === 0) return "None recorded yet.";
  return facts
    .slice(0, maxItems)
    .map(
      (f) =>
        `- [${f.category.toUpperCase()}] ${f.topic}: ${f.fact_text}`
    )
    .join("\n");
}

async function fetchGlobalMatches(
  userId: string,
  latestUserMessage: string
): Promise<DbMemoryFact[]> {
  if (!latestUserMessage.trim()) {
    const { globalFacts } = await listMemoryFacts(userId, null);
    return globalFacts.slice(0, 5);
  }

  // Run vector search if Gemini key is configured, otherwise list recent global facts
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    try {
      const { embedding } = await embed({
        model: google.embedding("gemini-embedding-001"),
        value: latestUserMessage.slice(0, 1200),
        providerOptions: {
          google: {
            outputDimensionality: 768,
            taskType: "RETRIEVAL_QUERY",
          },
        },
      });

      const matches = await searchGlobalMemoryFacts(userId, embedding, {
        limit: 5,
        threshold: 0.72,
      });

      if (matches.length >= 3) {
        return matches;
      }

      // Supplement with top recent global weak_topic/exam_date facts if vector matches < 3
      const { globalFacts } = await listMemoryFacts(userId, null);
      const seen = new Set(matches.map((m) => m.id));
      for (const fact of globalFacts) {
        if (!seen.has(fact.id)) {
          matches.push(fact);
          seen.add(fact.id);
        }
        if (matches.length >= 5) break;
      }
      return matches;
    } catch {
      const { globalFacts } = await listMemoryFacts(userId, null);
      return globalFacts.slice(0, 5);
    }
  }

  const { globalFacts } = await listMemoryFacts(userId, null);
  return globalFacts.slice(0, 5);
}

async function fetchOrHydrateHotChat(
  userId: string,
  chatId: string | null
): Promise<{ cache: HotChatCache | null; cacheHit: boolean }> {
  if (!isUuid(chatId)) {
    return { cache: null, cacheHit: false };
  }

  const cached = await getHotChatCache(chatId);
  if (cached) {
    return { cache: cached, cacheHit: true };
  }

  // Cache miss -> hydrate from Supabase Postgres / repository & backfill Redis
  const [chat, recentMessages, facts] = await Promise.all([
    getChat(userId, chatId),
    getRecentMessages(chatId, 12),
    listMemoryFacts(userId, chatId),
  ]);

  if (!chat) {
    return { cache: null, cacheHit: false };
  }

  const hydrated: HotChatCache = {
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

  void setHotChatCache(chatId, hydrated);
  return { cache: hydrated, cacheHit: false };
}

export async function assembleContextForTurn(
  userId: string,
  chatId: string | null,
  latestUserMessage: string
): Promise<AssembledMemoryContext> {
  const startedAt = performance.now();

  // Parallel Tier 1 (Redis Hot Window) + Tier 2 (Chat facts) + Tier 3 (Global pgvector)
  const [hotResult, globalMatches] = await Promise.all([
    fetchOrHydrateHotChat(userId, chatId),
    fetchGlobalMatches(userId, latestUserMessage),
  ]);

  const chatFacts = hotResult.cache?.chat_memory_facts ?? [];
  const summary =
    hotResult.cache?.rolling_summary?.trim() || "No summary yet for this chat.";

  return {
    chatMemorySummary: summary,
    chatMemoryFacts: formatFactsList(chatFacts, 8),
    globalStudentFacts: formatFactsList(globalMatches, 5),
    hotMessages: hotResult.cache?.recent_messages ?? [],
    cacheHit: hotResult.cacheHit,
    assemblyLatencyMs: Math.round(performance.now() - startedAt),
  };
}
