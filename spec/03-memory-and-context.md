# 03 — Memory & Context Management

## 1. Chat-Wise + Global 3-Tier Memory Architecture

To make the **Doubt Solver** and other roles feel genuinely intelligent without slowing down responses, memory is split into three latency-tiered layers:

| Tier | Scope | Storage | Latency | What Lives Here |
| :--- | :--- | :--- | :--- | :--- |
| **Tier 1: Hot Window** | Current Chat | Upstash Redis (`chat:{id}:hot`) | `< 15 ms` | Last 10–12 messages + active role + active Pomodoro task |
| **Tier 2: Chat-Wise Summary & Facts** | Current Chat | Supabase Postgres (`chats.rolling_summary`, `memory_facts` where `chat_id = current`) | `< 40 ms` | Compressed narrative of earlier doubts in this chat + chat-specific misconceptions |
| **Tier 3: Global Student Graph** | Cross-Chat | Supabase `pgvector` (`memory_facts` where `chat_id IS NULL`) | `< 80 ms` | Top-5 semantically relevant weak topics, mastered concepts, exam dates, and language prefs |

## 2. Context Assembly Pipeline (Per Turn)

Every `/api/chat` call runs this parallel read pipeline before invoking the LLM:

```ts
// Parallel fetch (< 100ms total)
const [hotCache, vectorMatches] = await Promise.all([
  redis.get(`chat:${chatId}:hot`),
  queryTopMemoryFacts(userId, latestUserMessage, { limit: 5, threshold: 0.72 }),
]);
```

### Strict Token Budget (Keeps TTFT Under 450ms)

| Context Block | Max Tokens | Priority |
| :--- | :---: | :--- |
| Global Base Preamble + Active Role System Prompt | `700` | Always included |
| Chat-Wise Rolling Summary | `400` | Always included (if > 10 turns) |
| Chat-Wise Memory Facts (up to 8 facts) | `300` | Always included |
| Global Semantic Memory Matches (Top 5 `pgvector`) | `300` | Always included |
| Hot Message Window (Last 10–12 turns) | `2,500` | Trimmed oldest-first if exceeded |
| Current User Message + Attached Rubric/Notes | `3,000` | Always included |
| **Total Input Ceiling** | **~7,200 tokens** | Keeps latency low & costs minimal |

## 3. Asynchronous Post-Turn Memory Extraction (Zero User Lag)

**Critical Rule:** Never block the chat stream to summarize or extract memories. Use Next.js `after()` (supported natively on Vercel) so the user gets their response immediately while memory updates run in the background:

```ts
import { after } from 'next/server';

// Inside POST /api/chat
after(async () => {
  await persistMessages(chatId, userMessage, assistantReply);
  await extractAndUpsertMemories(userId, chatId, userMessage, assistantReply);
  if (turnCount % 12 === 0) {
    await refreshRollingSummary(chatId);
  }
  await invalidateOrUpdateRedisHotCache(chatId);
});
```

### Background Memory Extractor Prompt

```text
Analyze the latest student-tutor exchange and extract ONLY enduring study facts worth remembering.
Return strict JSON: { "facts": [{ "scope": "chat" | "global", "category": "weak_topic" | "mastered_topic" | "misconception" | "exam_date" | "preference" | "goal", "topic": string, "fact_text": string }] }

Rules:
- Ignore greetings, filler, or temporary typos.
- Mark "misconception" if the student confused two concepts (e.g., "Confused BFS queue with DFS stack").
- Mark "mastered_topic" if the student correctly solved a check-in question without hints.
- Return { "facts": [] } if nothing new is worth saving.
```

## 4. Memory Transparency UI (Hackathon Trust Factor)

Judges love *seeing* memory work in real time:
- Render a collapsible Neo-Brutalist **"CHAT MEMORY"** drawer on the right sidebar displaying live chips (`WEAK TOPIC`, `MISCONCEPTION`, `MASTERED`, `EXAM DATE`).
- Allow the student to click `×` on any memory chip to delete it instantly (`DELETE /api/memory/:id`), proving user control and transparency.
