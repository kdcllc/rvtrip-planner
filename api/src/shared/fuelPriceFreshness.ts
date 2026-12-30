// When a cached weekly fuel price series counts as out of date.
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000

/** A series with no fetch time is stale. */
export function isStale(fetchedAt: Date | string | null, now: number): boolean {
  const at = fetchedAt ? new Date(fetchedAt).getTime() : 0
  return now - at > STALE_AFTER_MS
}
