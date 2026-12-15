import { NextResponse } from "next/server";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";
import {
  createRevisionCard,
  deleteRevisionCard,
  isUuid,
  listRevisionCards,
  reviewRevisionCard,
} from "@/lib/db/repository";

export async function GET() {
  const session = await getOrCreateGuestSession();
  const cards = await listRevisionCards(session.userId);
  const nowMs = Date.now();
  const dueNowCount = cards.filter(
    (c) => new Date(c.next_review_at).getTime() <= nowMs
  ).length;

  return session.attachCookie(
    NextResponse.json({
      cards,
      dueNowCount,
    })
  );
}

export async function POST(req: Request) {
  const session = await getOrCreateGuestSession();

  let body: {
    chatId?: string | null;
    topic?: string;
    front_question?: string;
    back_answer?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return session.attachCookie(
      NextResponse.json({ error: "Invalid JSON body." }, { status: 400 })
    );
  }

  if (
    !body.topic?.trim() ||
    !body.front_question?.trim() ||
    !body.back_answer?.trim()
  ) {
    return session.attachCookie(
      NextResponse.json(
        { error: "topic, front_question, and back_answer are required." },
        { status: 400 }
      )
    );
  }

  const card = await createRevisionCard(
    session.userId,
    isUuid(body.chatId) ? body.chatId : null,
    {
      topic: body.topic,
      front_question: body.front_question,
      back_answer: body.back_answer,
    }
  );

  return session.attachCookie(NextResponse.json({ card }, { status: 201 }));
}

export async function PATCH(req: Request) {
  const session = await getOrCreateGuestSession();

  let body: {
    cardId?: string;
    quality?: number;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return session.attachCookie(
      NextResponse.json({ error: "Invalid JSON body." }, { status: 400 })
    );
  }

  if (!isUuid(body.cardId) || typeof body.quality !== "number") {
    return session.attachCookie(
      NextResponse.json(
        { error: "Valid cardId and numeric quality (0-5) are required." },
        { status: 400 }
      )
    );
  }

  const updated = await reviewRevisionCard(
    session.userId,
    body.cardId,
    body.quality
  );
  if (!updated) {
    return session.attachCookie(
      NextResponse.json({ error: "Revision card not found." }, { status: 404 })
    );
  }

  return session.attachCookie(NextResponse.json({ card: updated }));
}

export async function DELETE(req: Request) {
  const session = await getOrCreateGuestSession();
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");

  if (!isUuid(id)) {
    return session.attachCookie(
      NextResponse.json({ error: "Valid id query param required." }, { status: 400 })
    );
  }

  const deleted = await deleteRevisionCard(session.userId, id);
  if (!deleted) {
    return session.attachCookie(
      NextResponse.json({ error: "Revision card not found." }, { status: 404 })
    );
  }

  return session.attachCookie(NextResponse.json({ deleted: true, id }));
}
