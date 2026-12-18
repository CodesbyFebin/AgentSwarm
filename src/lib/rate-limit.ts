/**
 * Fixed-window rate limiting, in process.
 *
 * Good enough to blunt credential stuffing and playground abuse on a single
 * instance. Multi-instance deployments should put a shared limiter (Redis or
 * the edge platform) in front; that is stated in the README rather than
 * pretended away.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
let clock: () => number = () => Date.now();

/** Test seam. */
export function setClockForTests(fn: (() => number) | null): void {
  clock = fn ?? (() => Date.now());
}

export function resetRateLimits(): void {
  buckets.clear();
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = clock();
  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }

  existing.count += 1;
  if (existing.count > limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, remaining: limit - existing.count, retryAfterSeconds: 0 };
}

/** Best-effort client identity from proxy headers, for rate-limit keys only. */
export function clientKey(headers: Headers, scope: string): string {
  const forwarded = headers.get("x-forwarded-for") ?? "";
  const ip = forwarded.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";
  return `${scope}:${ip}`;
}
