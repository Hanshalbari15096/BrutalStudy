import { NextResponse } from "next/server";
import { getOrCreateGuestSession } from "@/lib/auth/guestSession";
import {
  isUuid,
  listPomodoroSessions,
  listStudyPlansWithTasks,
  recordPomodoroSession,
  updateStudyTask,
} from "@/lib/db/repository";
import type { PomodoroMode, TaskStatus } from "@/lib/db/types";

const VALID_MODES = new Set<PomodoroMode>(["focus", "short_break", "long_break"]);
const VALID_STATUSES = new Set<TaskStatus>(["todo", "in_progress", "done"]);

export async function GET() {
  const session = await getOrCreateGuestSession();

  const [plans, sessions] = await Promise.all([
    listStudyPlansWithTasks(session.userId),
    listPomodoroSessions(session.userId, 10),
  ]);

  return session.attachCookie(
    NextResponse.json({
      plans,
      sessions,
    })
  );
}

export async function POST(req: Request) {
  const session = await getOrCreateGuestSession();

  let body: {
    sessionId?: string | null;
    taskId?: string | null;
    mode?: string;
    duration_minutes?: number;
    completed?: boolean;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return session.attachCookie(
      NextResponse.json({ error: "Invalid JSON body." }, { status: 400 })
    );
  }

  const mode: PomodoroMode = VALID_MODES.has(body.mode as PomodoroMode)
    ? (body.mode as PomodoroMode)
    : "focus";
  const durationMinutes = Math.max(
    1,
    Math.min(90, Math.round(Number(body.duration_minutes) || 25))
  );

  const recorded = await recordPomodoroSession(session.userId, {
    sessionId: isUuid(body.sessionId) ? body.sessionId : null,
    taskId: isUuid(body.taskId) ? body.taskId : null,
    mode,
    durationMinutes,
    completed: Boolean(body.completed),
  });

  return session.attachCookie(NextResponse.json({ session: recorded }, { status: 201 }));
}

export async function PATCH(req: Request) {
  const session = await getOrCreateGuestSession();

  let body: {
    taskId?: string;
    status?: string;
    completed_pomodoros?: number;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return session.attachCookie(
      NextResponse.json({ error: "Invalid JSON body." }, { status: 400 })
    );
  }

  if (!isUuid(body.taskId)) {
    return session.attachCookie(
      NextResponse.json({ error: "Valid taskId is required." }, { status: 400 })
    );
  }

  const patch: { status?: TaskStatus; completed_pomodoros?: number } = {};
  if (VALID_STATUSES.has(body.status as TaskStatus)) {
    patch.status = body.status as TaskStatus;
  }
  if (typeof body.completed_pomodoros === "number") {
    patch.completed_pomodoros = Math.max(0, Math.floor(body.completed_pomodoros));
  }

  const updated = await updateStudyTask(session.userId, body.taskId, patch);
  if (!updated) {
    return session.attachCookie(
      NextResponse.json({ error: "Task not found." }, { status: 404 })
    );
  }

  return session.attachCookie(NextResponse.json({ task: updated }));
}
