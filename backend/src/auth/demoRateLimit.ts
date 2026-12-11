export const DEMO_RATE_LIMIT_MAX = 10;
export const DEMO_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

// In-memory, per-process: counters reset on restart and are not shared across instances.
const buckets = new Map<string, { count: number; resetAt: number }>();

/** Count one attempt for this IP. Returns false once the IP has used up its window. */
export function consumeDemoQuota(ip: string, now = Date.now()): boolean {
  // Prune expired windows so the map only holds IPs seen in the last window.
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }

  const bucket = buckets.get(ip);
  if (!bucket) {
    buckets.set(ip, { count: 1, resetAt: now + DEMO_RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (bucket.count >= DEMO_RATE_LIMIT_MAX) return false;
  bucket.count += 1;
  return true;
}

export function getDemoRateLimitSizeForTests(): number {
  return buckets.size;
}

export function resetDemoRateLimitForTests(): void {
  buckets.clear();
}
