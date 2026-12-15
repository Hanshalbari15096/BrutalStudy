import { NextResponse } from "next/server";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";
import { isRedisConfigured } from "@/lib/db/redis";
import {
  isUuid,
  listMemoryFacts,
  upsertMemoryFact,
} from "@/lib/db/repository";
import { isSupabaseConfigured } from "@/lib/db/supabase";
import type { MemoryCategory } from "@/lib/db/types";

const VALID_CATEGORIES = new Set<MemoryCategory>([
  "weak_topic",
  "mastered_topic",
  "misconception",
  "exam_date",
  "preference",
  "goal",
]);

export async function GET(req: Request) {
  const session = await getOrCreateGuestSession();
  const { searchParams } = new URL(req.url);
  const chatId = searchParams.get("chatId");

  const { chatFacts, globalFacts } = await listMemoryFacts(
    session.userId,
    isUuid(chatId) ? chatId : null
  );

  const res = NextResponse.json({
    chatFacts,
    globalFacts,
    storageMode: isSupabaseConfigured() ? "supabase" : "local-fallback",
    redisEnabled: isRedisConfigured(),
  });

  return session.attachCookie(res);
}

export async function POST(req: Request) {
  const session = await getOrCreateGuestSession();

  let body: {
    scope?: "chat" | "global";
    chatId?: string | null;
    category?: string;
    topic?: string;
    fact_text?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return session.attachCookie(
      NextResponse.json({ error: "Invalid JSON body." }, { status: 400 })
    );
  }

  const category = body.category as MemoryCategory;
  if (!VALID_CATEGORIES.has(category) || !body.topic?.trim() || !body.fact_text?.trim()) {
    return session.attachCookie(
      NextResponse.json(
        { error: "Provide valid category, topic, and fact_text." },
        { status: 400 }
      )
    );
  }

  const chatId =
    body.scope === "chat" && isUuid(body.chatId) ? body.chatId : null;

  const fact = await upsertMemoryFact({
    userId: session.userId,
    chatId,
    category,
    topic: body.topic,
    factText: body.fact_text,
  });

  return session.attachCookie(NextResponse.json({ fact }, { status: 201 }));
}
