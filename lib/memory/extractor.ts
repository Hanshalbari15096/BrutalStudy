import { google } from "@ai-sdk/google";
import { embed, generateText, Output } from "ai";
import { z } from "zod";
import {
  appendMessages,
  getMessageCount,
  getOrCreateChat,
  getRecentMessages,
  isUuid,
  refreshHotChatCache,
  updateChat,
  upsertMemoryFact,
} from "@/lib/db/repository";

const ExtractedFactsSchema = z.object({
  facts: z.array(
    z.object({
      scope: z.enum(["chat", "global"]),
      category: z.enum([
        "weak_topic",
        "mastered_topic",
        "misconception",
        "exam_date",
        "preference",
        "goal",
      ]),
      topic: z.string().min(1).max(80),
      fact_text: z.string().min(1).max(280),
    })
  ),
});

function buildAutoTitle(userText: string): string {
  const cleaned = userText.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New Study Session";
  return cleaned.length > 42 ? `${cleaned.slice(0, 42)}...` : cleaned;
}

async function generateFactEmbedding(text: string): Promise<number[] | null> {
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) return null;
  try {
    const { embedding } = await embed({
      model: google.embedding("gemini-embedding-001"),
      value: text.slice(0, 800),
      providerOptions: {
        google: {
          outputDimensionality: 768,
          taskType: "RETRIEVAL_DOCUMENT",
        },
      },
    });
    return embedding;
  } catch {
    return null;
  }
}

export async function extractAndUpsertMemories(
  userId: string,
  chatId: string,
  userMessage: string,
  assistantReply: string
): Promise<void> {
  if (
    !process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    !userMessage.trim() ||
    !assistantReply.trim()
  ) {
    return;
  }

  try {
    const { output } = await generateText({
      model: google("gemini-2.5-flash"),
      output: Output.object({
        schema: ExtractedFactsSchema,
      }),
      prompt: `Analyze the latest student-tutor exchange and extract ONLY enduring study facts worth remembering.
Return strict JSON: { "facts": [{ "scope": "chat" | "global", "category": "weak_topic" | "mastered_topic" | "misconception" | "exam_date" | "preference" | "goal", "topic": string, "fact_text": string }] }

Rules:
- Ignore greetings, filler, or temporary typos.
- Mark "misconception" if the student confused two concepts (e.g., "Confused BFS queue with DFS stack").
- Mark "mastered_topic" if the student correctly solved a check-in question without hints.
- Mark "weak_topic" if the student explicitly struggles with or asks to clarify a core concept.
- Use scope "chat" for conversation-specific misconceptions or active thread doubts, and scope "global" for enduring weak_topic, mastered_topic, exam_date, preference, or goal facts that apply across all chats.
- Return { "facts": [] } if nothing new is worth saving.

STUDENT:
${userMessage.slice(0, 1500)}

TUTOR:
${assistantReply.slice(0, 1800)}`,
    });

    const facts = output?.facts ?? [];
    if (facts.length === 0) return;

    await Promise.all(
      facts.slice(0, 4).map(async (fact) => {
        const embedding = await generateFactEmbedding(
          `${fact.category} ${fact.topic}: ${fact.fact_text}`
        );
        await upsertMemoryFact({
          userId,
          chatId: fact.scope === "chat" ? chatId : null,
          category: fact.category,
          topic: fact.topic,
          factText: fact.fact_text,
          confidence: 0.85,
          embedding,
        });
      })
    );
  } catch (err) {
    console.error("[memory/extractor] extraction failed:", err);
  }
}

async function refreshRollingSummary(
  userId: string,
  chatId: string
): Promise<void> {
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) return;

  try {
    const recent = await getRecentMessages(chatId, 16);
    if (recent.length === 0) return;

    const transcript = recent
      .map((m) => `${m.sender.toUpperCase()}: ${m.content.slice(0, 500)}`)
      .join("\n");

    const { text } = await generateText({
      model: google("gemini-2.5-flash"),
      prompt: `Summarize this study conversation in under 120 words, capturing key topics covered, resolved doubts, and open questions:\n\n${transcript}`,
    });

    if (text.trim()) {
      await updateChat(userId, chatId, {
        rolling_summary: text.trim(),
        last_summarized_at: new Date().toISOString(),
      });
    }
  } catch (err) {
    console.error("[memory/extractor] rolling summary failed:", err);
  }
}

export async function runPostTurnMemoryPipeline(params: {
  userId: string;
  chatId: string;
  roleUsed: string;
  userText: string;
  assistantText: string;
  latencyMs?: number | null;
}): Promise<void> {
  const { userId, chatId, roleUsed, userText, assistantText, latencyMs } = params;
  if (!isUuid(chatId)) return;

  try {
    const chat = await getOrCreateChat(userId, chatId, roleUsed);

    await appendMessages(chatId, [
      {
        sender: "user",
        role_used: roleUsed,
        content: userText,
      },
      {
        sender: "assistant",
        role_used: roleUsed,
        content: assistantText,
        latency_ms: latencyMs ?? null,
      },
    ]);

    if (chat.title === "New Study Session" && userText.trim()) {
      await updateChat(userId, chatId, {
        title: buildAutoTitle(userText),
        active_role: roleUsed,
      });
    } else if (chat.active_role !== roleUsed) {
      await updateChat(userId, chatId, { active_role: roleUsed });
    }

    await extractAndUpsertMemories(userId, chatId, userText, assistantText);

    const msgCount = await getMessageCount(chatId);
    if (msgCount >= 12 && msgCount % 12 === 0) {
      await refreshRollingSummary(userId, chatId);
    }

    await refreshHotChatCache(userId, chatId);
  } catch (err) {
    console.error("[memory/pipeline] post-turn pipeline failed:", err);
  }
}
