export type RateLimitDecision = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
};

type WindowEntry = { count: number; resetAt: number };

export function createRequestRateLimiter(options: {
  windowMs?: number;
  maxEntries?: number;
  now?: () => number;
} = {}) {
  const windowMs = options.windowMs ?? 60_000;
  const maxEntries = options.maxEntries ?? 10_000;
  const now = options.now ?? Date.now;
  if (!Number.isSafeInteger(windowMs) || windowMs <= 0) throw new Error("Rate-limit window must be a positive integer.");
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new Error("Rate-limit capacity must be a positive integer.");
  const windows = new Map<string, WindowEntry>();

  return {
    consume(key: string, limit: number): RateLimitDecision {
      if (!key.trim() || !Number.isSafeInteger(limit) || limit < 1) {
        throw new Error("A non-empty rate-limit key and positive integer limit are required.");
      }
      const currentTime = now();
      let entry = windows.get(key);
      if (!entry || currentTime >= entry.resetAt) {
        entry = { count: 0, resetAt: currentTime + windowMs };
        windows.set(key, entry);
      }
      entry.count += 1;

      if (windows.size > maxEntries) {
        for (const [storedKey, stored] of windows) {
          if (currentTime >= stored.resetAt) windows.delete(storedKey);
          if (windows.size <= maxEntries) break;
        }
        while (windows.size > maxEntries) {
          const oldestKey = windows.keys().next().value;
          if (oldestKey === undefined) break;
          windows.delete(oldestKey);
        }
      }

      const allowed = entry.count <= limit;
      return {
        allowed,
        limit,
        remaining: Math.max(0, limit - entry.count),
        resetAt: entry.resetAt,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - currentTime) / 1000))
      };
    }
  };
}
