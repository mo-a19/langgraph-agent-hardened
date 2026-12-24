/** Slows down password guessing. Kept in memory, so it counts per server process. */
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const failures = new Map<string, { count: number; until: number }>();

/** The last x-forwarded-for address is the one your own proxy added; the first can be invented. */
export const clientKey = (headers: Headers) =>
  headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "direct";

export function isBlocked(key: string, now = Date.now()): boolean {
  const entry = failures.get(key);
  return !!entry && entry.until > now && entry.count >= MAX_FAILURES;
}

export function addFailure(key: string, now = Date.now()): void {
  for (const [other, entry] of failures) if (entry.until <= now) failures.delete(other);
  const entry = failures.get(key);
  if (entry) entry.count++;
  else failures.set(key, { count: 1, until: now + WINDOW_MS });
}

export const clearFailures = (key: string) => failures.delete(key);
