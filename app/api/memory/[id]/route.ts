import { NextResponse } from "next/server";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";
import { deleteMemoryFact, isUuid } from "@/lib/db/repository";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getOrCreateGuestSession();
  const { id } = await context.params;

  if (!isUuid(id)) {
    return session.attachCookie(
      NextResponse.json({ error: "Invalid memory fact id." }, { status: 400 })
    );
  }

  const result = await deleteMemoryFact(session.userId, id);
  if (!result.deleted) {
    return session.attachCookie(
      NextResponse.json({ error: "Memory fact not found." }, { status: 404 })
    );
  }

  return session.attachCookie(
    NextResponse.json({ deleted: true, id, chatId: result.chatId })
  );
}
