import { createRateLimitRepository } from "@globalcommunityofdomainexpert/rate-limit";

/**
 * Fixed-window attempt limiter, counted in the database (GCODE_RATE_LIMITS, through the shared rate-limit package), so every
 * server instance shares one count, as in Gcode-Events and gcode.in. If the database can't be reached (or isn't configured,
 * e.g. local work through ORDS only) it falls back to a count held in this process, so a database problem never blocks a
 * request and never leaves a route without a limit. Pair a per-IP key with a per-account key: one attacker can't grind one
 * account from many places for free, and can't lock a victim out of everything from one place.
 */
export interface LimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

const repo = createRateLimitRepository();
// Keys are shared with the other apps' limits in one table.
const PREFIX = "advisory:";

interface Window {
  count: number;
  resetAt: number;
}
const windows = new Map<string, Window>();
const MAX_KEYS = 10_000;

function hitInMemory(key: string, limit: number, windowSeconds: number): LimitResult {
  const now = Date.now();
  if (windows.size > MAX_KEYS) {
    for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
    if (windows.size > MAX_KEYS) windows.clear();
  }
  const current = windows.get(key);
  if (!current || current.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  current.count += 1;
  return current.count > limit
    ? { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) }
    : { allowed: true, retryAfterSeconds: 0 };
}

let warned = false;

export async function hit(key: string, limit: number, windowSeconds: number): Promise<LimitResult> {
  // Local testing only: DISABLE_RATE_LIMIT=true in .env.local. Ignored in a production build.
  if (process.env.DISABLE_RATE_LIMIT === "true" && process.env.NODE_ENV !== "production") {
    return { allowed: true, retryAfterSeconds: 0 };
  }
  try {
    const { hits, windowStart } = await repo.hit(PREFIX + key, windowSeconds);
    if (hits <= limit) return { allowed: true, retryAfterSeconds: 0 };
    const elapsed = (Date.now() - windowStart.getTime()) / 1000;
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(windowSeconds - elapsed)) };
  } catch (err) {
    if (!warned) {
      warned = true;
      console.error("[rate-limit] database count unavailable, counting in memory", err);
    }
    return hitInMemory(key, limit, windowSeconds);
  }
}
