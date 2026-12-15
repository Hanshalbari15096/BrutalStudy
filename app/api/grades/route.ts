import { NextResponse } from "next/server";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";
import { listAssignmentGrades } from "@/lib/db/repository";

export async function GET() {
  const session = await getOrCreateGuestSession();
  const grades = await listAssignmentGrades(session.userId, 15);
  return session.attachCookie(NextResponse.json({ grades }));
}
