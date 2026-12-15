import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { ensureUserExists, isUuid } from "@/lib/db/repository";

export const GUEST_COOKIE_NAME = "brutalstudy_guest_uid";
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export interface GuestSession {
  userId: string;
  isNew: boolean;
  attachCookie: (res: NextResponse) => NextResponse;
}

export async function getOrCreateGuestSession(): Promise<GuestSession> {
  const cookieStore = await cookies();
  const existing = cookieStore.get(GUEST_COOKIE_NAME)?.value;

  const isNew = !isUuid(existing);
  const userId = isNew ? crypto.randomUUID() : existing;

  try {
    await ensureUserExists(userId);
  } catch {
    // Non-fatal if DB is temporarily unreachable
  }

  return {
    userId,
    isNew,
    attachCookie: (res: NextResponse) => {
      if (isNew) {
        res.cookies.set(GUEST_COOKIE_NAME, userId, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: ONE_YEAR_SECONDS,
        });
      }
      return res;
    },
  };
}
