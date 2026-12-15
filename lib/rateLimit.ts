import { Ratelimit } from "@upstash/ratelimit";
import { NextResponse } from "next/server";
import { getRedis } from "@/lib/db/redis";

export type RateLimitScope = "chat" | "voice";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  reset: number;
  backend: "upstash" | "memory";
}

const SCOPE_LIMITS: Record<RateLimitScope, number> = {
  chat: 30, // 30 req/min per 07-architecture.md
  voice: 5, // 5 req/min per 07-architecture.md
};

const WINDOW_MS = 60_000;

let chatLimiter: Ratelimit | null = null;
let voiceLimiter: Ratelimit | null = null;

const globalForRateLimit = globalThis as typeof globalThis & {
  __brutalRateLimitStore?: Map<string, number[]>;
};

function getMemoryStore(): Map<string, number[]> {
  if (!globalForRateLimit.__brutalRateLimitStore) {
    globalForRateLimit.__brutalRateLimitStore = new Map();
  }
  return globalForRateLimit.__brutalRateLimitStore;
}

function getUpstashLimiter(scope: RateLimitScope): Ratelimit | null {
  const redis = getRedis();
  if (!redis) return null;

  if (scope === "chat") {
    if (!chatLimiter) {
      chatLimiter = new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(SCOPE_LIMITS.chat, "1 m"),
        analytics: false,
        prefix: "brutalstudy:rl:chat",
      });
    }
    return chatLimiter;
  }

  if (!voiceLimiter) {
    voiceLimiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(SCOPE_LIMITS.voice, "1 m"),
      analytics: false,
      prefix: "brutalstudy:rl:voice",
    });
  }
  return voiceLimiter;
}

export function extractClientIdentifier(
  req: Request,
  userId?: string | null
): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const ip =
    forwarded?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "127.0.0.1";
  return userId ? `${userId}:${ip}` : ip;
}

export async function checkRateLimit(
  scope: RateLimitScope,
  identifier: string
): Promise<RateLimitResult> {
  const limit = SCOPE_LIMITS[scope];
  const limiter = getUpstashLimiter(scope);

  if (limiter) {
    try {
      const res = await limiter.limit(identifier);
      return {
        allowed: res.success,
        limit: res.limit,
        remaining: res.remaining,
        reset: res.reset,
        backend: "upstash",
      };
    } catch {
      // Fall back to in-memory limiter if Redis temporarily fails
    }
  }

  const now = Date.now();
  const key = `${scope}:${identifier}`;
  const store = getMemoryStore();
  const timestamps = (store.get(key) ?? []).filter((ts) => now - ts < WINDOW_MS);

  if (timestamps.length >= limit) {
    const oldest = timestamps[0] ?? now;
    store.set(key, timestamps);
    return {
      allowed: false,
      limit,
      remaining: 0,
      reset: oldest + WINDOW_MS,
      backend: "memory",
    };
  }

  timestamps.push(now);
  store.set(key, timestamps);
  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - timestamps.length),
    reset: now + WINDOW_MS,
    backend: "memory",
  };
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(result.reset),
    "X-RateLimit-Backend": result.backend,
  };
}

export function rateLimitExceededResponse(
  result: RateLimitResult
): NextResponse {
  const retryAfterSec = Math.max(
    1,
    Math.ceil((result.reset - Date.now()) / 1000)
  );
  return NextResponse.json(
    {
      error: `Rate limit exceeded (${result.limit} req/min). Please retry in ${retryAfterSec}s.`,
    },
    {
      status: 429,
      headers: {
        ...rateLimitHeaders(result),
        "Retry-After": String(retryAfterSec),
      },
    }
  );
}
