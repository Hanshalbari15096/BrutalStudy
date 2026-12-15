import { NextResponse } from "next/server";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";
import { isValidStudyRole } from "@/lib/ai/prompts";
import {
  createChat,
  getChatWithMessages,
  listChats,
  isUuid,
} from "@/lib/db/repository";
import { isSupabaseConfigured } from "@/lib/db/supabase";

export async function GET(req: Request) {
  const session = await getOrCreateGuestSession();
  const { searchParams } = new URL(req.url);
  const requestedChatId = searchParams.get("chatId");

  let chats = await listChats(session.userId);
  if (chats.length === 0) {
    const initial = await createChat(session.userId, {
      title: "New Study Session",
      active_role: "doubt_solver",
    });
    chats = [initial];
  }

  const targetChatId =
    isUuid(requestedChatId) && chats.some((c) => c.id === requestedChatId)
      ? requestedChatId
      : chats[0].id;

  const activeDetails = await getChatWithMessages(session.userId, targetChatId);

  const res = NextResponse.json({
    userId: session.userId,
    storageMode: isSupabaseConfigured() ? "supabase" : "local-fallback",
    chats,
    activeChatId: targetChatId,
    messages: activeDetails?.messages ?? [],
  });

  return session.attachCookie(res);
}

export async function POST(req: Request) {
  const session = await getOrCreateGuestSession();

  let body: { id?: string; title?: string; active_role?: string; subject?: string } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    // Allow empty POST body
  }

  const activeRole = isValidStudyRole(body.active_role)
    ? body.active_role
    : "doubt_solver";

  const chat = await createChat(session.userId, {
    id: body.id,
    title: body.title,
    active_role: activeRole,
    subject: body.subject ?? null,
  });

  const res = NextResponse.json({ chat }, { status: 201 });
  return session.attachCookie(res);
}
