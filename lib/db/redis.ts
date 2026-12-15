import { Redis } from "@upstash/redis";
import type { HotChatCache } from "@/lib/db/types";

const HOT_CACHE_TTL_SECONDS = 1800; // 30 minutes per 01-data-and-sync.md
let cachedRedis: Redis | null = null;

export function isRedisConfigured(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  );
}

export function getRedis(): Redis | null {
  if (!isRedisConfigured()) return null;

  if (!cachedRedis) {
    cachedRedis = new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL!,
      token: process.env.UPSTASH_REDIS_REST_TOKEN!,
    });
  }

  return cachedRedis;
}

export function hotChatKey(chatId: string): string {
  return `chat:${chatId}:hot`;
}

export async function getHotChatCache(
  chatId: string
): Promise<HotChatCache | null> {
  const redis = getRedis();
  if (!redis) return null;

  try {
    const data = await redis.get<HotChatCache>(hotChatKey(chatId));
    return data ?? null;
  } catch {
    return null;
  }
}

export async function setHotChatCache(
  chatId: string,
  payload: HotChatCache
): Promise<void> {
  const redis = getRedis();
  if (!redis) return;

  try {
    await redis.set(hotChatKey(chatId), payload, { ex: HOT_CACHE_TTL_SECONDS });
  } catch {
    // Non-fatal cache write failure
  }
}

export async function invalidateHotChatCache(chatId: string): Promise<void> {
  const redis = getRedis();
  if (!redis) return;

  try {
    await redis.del(hotChatKey(chatId));
  } catch {
    // Non-fatal cache delete failure
  }
}
