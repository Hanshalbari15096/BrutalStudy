import { NextRequest } from "next/server";
import {
  getOrCreateGuestSession,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guestSession";
import {
  discoverOpenCodeModels,
  streamOpenCodeAgentTask,
} from "@/lib/ai/opencode";
import {
  checkRateLimit,
  extractClientIdentifier,
  rateLimitExceededResponse,
  rateLimitHeaders,
} from "@/lib/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 120;

interface OpenCodeTaskBody {
  modelId?: string;
  prompt?: string;
  sessionId?: string;
  agent?: string;
}

export async function POST(req: NextRequest) {
  const session = await getOrCreateGuestSession();
  const rl = await checkRateLimit(
    "chat",
    extractClientIdentifier(req, session.userId)
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl);
  }

  let body: OpenCodeTaskBody;
  try {
    body = (await req.json()) as OpenCodeTaskBody;
  } catch {
    return Response.json(
      { error: "Invalid JSON payload." },
      { status: 400, headers: rateLimitHeaders(rl) }
    );
  }

  const modelId = typeof body.modelId === "string" ? body.modelId.trim() : "";
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const sessionId =
    typeof body.sessionId === "string" && body.sessionId.trim()
      ? body.sessionId.trim()
      : undefined;
  const agent =
    typeof body.agent === "string" && body.agent.trim()
      ? body.agent.trim()
      : undefined;

  if (!modelId) {
    return Response.json(
      { error: "Select or connect an OpenCode model first." },
      { status: 400, headers: rateLimitHeaders(rl) }
    );
  }

  if (!prompt) {
    return Response.json(
      { error: "Enter an AI agent task prompt." },
      { status: 400, headers: rateLimitHeaders(rl) }
    );
  }

  const discovery = await discoverOpenCodeModels();
  if (!discovery.installed) {
    return Response.json(
      {
        error:
          discovery.error ||
          "OpenCode CLI is not installed on this system.",
      },
      { status: 503, headers: rateLimitHeaders(rl) }
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of streamOpenCodeAgentTask({
          modelId,
          prompt,
          sessionId,
          agent,
          signal: req.signal,
        })) {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        controller.enqueue(
          encoder.encode(`${JSON.stringify({ kind: "error", error: msg })}\n`)
        );
      } finally {
        controller.close();
      }
    },
  });

  const headers: Record<string, string> = {
    ...rateLimitHeaders(rl),
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
  };
  if (session.isNew) {
    headers["Set-Cookie"] = `${GUEST_COOKIE_NAME}=${session.userId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`;
  }

  return new Response(stream, { status: 200, headers });
}
