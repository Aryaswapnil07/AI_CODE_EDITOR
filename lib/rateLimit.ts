export interface RateLimitConfig {
  bucket: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const buckets = new Map<string, number[]>();
const MAX_TRACKED_KEYS = 5_000;

export function getClientIdentifier(req: Request, userId?: string | null): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const realIp = req.headers.get("x-real-ip");
  const ip =
    forwarded?.split(",")[0]?.trim() || realIp?.trim() || "local";
  return userId ? `${ip}:u:${userId}` : `${ip}:anon`;
}

/**
 * In-memory sliding-window rate limiter for API routes.
 */
export function checkRateLimit(
  req: Request,
  config: RateLimitConfig,
  userId?: string | null
): RateLimitResult {
  const now = Date.now();
  const windowStart = now - config.windowMs;
  const key = `${config.bucket}:${getClientIdentifier(req, userId)}`;

  if (buckets.size > MAX_TRACKED_KEYS) {
    buckets.clear();
  }

  const timestamps = (buckets.get(key) ?? []).filter((t) => t > windowStart);

  if (timestamps.length >= config.limit) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + config.windowMs - now) / 1000)
    );
    buckets.set(key, timestamps);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  timestamps.push(now);
  buckets.set(key, timestamps);
  return {
    allowed: true,
    remaining: Math.max(0, config.limit - timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function rateLimitExceededResponse(retryAfterSeconds: number): Response {
  return Response.json(
    { error: "Too many requests. Please slow down and try again shortly." },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
      },
    }
  );
}
