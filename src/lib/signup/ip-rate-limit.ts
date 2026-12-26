/**
 * In-memory sliding-window rate limiter keyed by caller identity (typically IP).
 * Process-local — enough to blunt scraping on a single serverless instance.
 */

type TimestampMs = number;

const buckets = new Map<string, TimestampMs[]>();

export const SIGNUP_CHECK_EMAIL_RATE_LIMIT = 20;
export const SIGNUP_CHECK_EMAIL_WINDOW_MS = 60_000;

export type IpRateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

export function consumeIpRateLimit(options: {
  key: string;
  limit: number;
  windowMs: number;
  now?: number;
}): IpRateLimitResult {
  const now = options.now ?? Date.now();
  const cutoff = now - options.windowMs;
  const recent = (buckets.get(options.key) ?? []).filter((t) => t > cutoff);
  if (recent.length >= options.limit) {
    buckets.set(options.key, recent);
    const oldest = recent[0] ?? now;
    const retryAfterMs = oldest + options.windowMs - now;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
    };
  }
  recent.push(now);
  buckets.set(options.key, recent);
  return { allowed: true };
}

export function resetIpRateLimitForTests(): void {
  buckets.clear();
}
