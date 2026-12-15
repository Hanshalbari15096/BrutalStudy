import { NextResponse } from "next/server";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";
import { isValidStudyRole } from "@/lib/ai/prompts";
import {
  deleteChat,
  getChatWithMessages,
  isUuid,
  updateChat,
} from "@/lib/db/repository";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getOrCreateGuestSession();
  const { id } = await context.params;

  if (!isUuid(id)) {
    return session.attachCookie(
      NextResponse.json({ error: "Invalid chat id." }, { status: 400 })
    );
  }

  const details = await getChatWithMessages(session.userId, id);
  if (!details) {
    return session.attachCookie(
      NextResponse.json({ error: "Chat not found." }, { status: 404 })
    );
  }

  return session.attachCookie(NextResponse.json(details));
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getOrCreateGuestSession();
  const { id } = await context.params;

  if (!isUuid(id)) {
    return session.attachCookie(
      NextResponse.json({ error: "Invalid chat id." }, { status: 400 })
    );
  }

  let body: { title?: string; active_role?: string } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return session.attachCookie(
      NextResponse.json({ error: "Invalid JSON body." }, { status: 400 })
    );
  }

  const patch: { title?: string; active_role?: string } = {};
  if (typeof body.title === "string" && body.title.trim()) {
    patch.title = body.title.trim();
  }
  if (isValidStudyRole(body.active_role)) {
    patch.active_role = body.active_role;
  }

  const updated = await updateChat(session.userId, id, patch);
  if (!updated) {
    return session.attachCookie(
      NextResponse.json({ error: "Chat not found." }, { status: 404 })
    );
  }

  return session.attachCookie(NextResponse.json({ chat: updated }));
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getOrCreateGuestSession();
  const { id } = await context.params;

  if (!isUuid(id)) {
    return session.attachCookie(
      NextResponse.json({ error: "Invalid chat id." }, { status: 400 })
    );
  }

  const deleted = await deleteChat(session.userId, id);
  if (!deleted) {
    return session.attachCookie(
      NextResponse.json({ error: "Chat not found." }, { status: 404 })
    );
  }

  return session.attachCookie(NextResponse.json({ deleted: true, id }));
}
