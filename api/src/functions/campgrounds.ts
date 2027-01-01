// Federal campgrounds near a point, from RIDB (recreation.gov), cached in dbo.campground_cache.
//   GET /api/campgrounds?lat=&lng=&radiusMi=
// RIDB_API_KEY is optional and is never logged or returned; RIDB failures are logged by error
// name only and answered from the cache (any age) or with an empty list.
import { app } from '@azure/functions'
import type { HttpRequest, HttpResponseInit } from '@azure/functions'
import { CampgroundSearchQuerySchema, CampgroundSearchResponseSchema } from '../contract/campground'
import type { Campground, CampgroundSearchQuery, CampgroundSearchResponse } from '../contract/campground'
import { formatZodError } from '../contract/errors'
import { cacheKey, readCache, writeCache } from '../shared/campgroundCache'
import type { CachedCampgrounds } from '../shared/campgroundCache'
import { getRidbApiKey } from '../shared/config'
import { DatabaseUnavailableError } from '../shared/db'
import { error, fromException, json } from '../shared/http'
import {
  campsiteSummary,
  RidbRateLimitedError,
  RidbUnauthorizedError,
  RidbUnavailableError,
  searchFacilities,
} from '../shared/ridb'
import { validateSession } from '../shared/session'

const DAY_MS = 86_400_000
const COMPLETE_TTL_MS = 7 * DAY_MS
const PARTIAL_TTL_MS = DAY_MS
const RIDB_BUDGET_MS = 20_000
const RIDB_MAX_RADIUS_MI = 25
const MAX_SUMMARIES = 10

function isFresh(entry: CachedCampgrounds): boolean {
  return Date.now() - entry.fetchedAt.getTime() <= (entry.complete ? COMPLETE_TTL_MS : PARTIAL_TTL_MS)
}

/** Relative distance for sorting only (equirectangular approximation). */
function distanceFrom({ lat, lng }: CampgroundSearchQuery, c: Campground): number {
  const dLng = (((c.lng - lng + 540) % 360) - 180) * Math.cos((lat * Math.PI) / 180)
  return Math.hypot(c.lat - lat, dLng)
}

/** Adds RV length and hookups to the nearest reservable facilities; the first failure stops. */
async function addSummaries(
  facilities: Campground[],
  search: CampgroundSearchQuery,
  apiKey: string,
  signal: AbortSignal,
): Promise<{ campgrounds: Campground[]; complete: boolean }> {
  const campgrounds = [...facilities]
  const nearest = facilities
    .filter((c) => c.reservable)
    .sort((a, b) => distanceFrom(search, a) - distanceFrom(search, b))
    .slice(0, MAX_SUMMARIES)
  for (const facility of nearest) {
    try {
      const summary = await campsiteSummary(facility.id.slice('ridb:'.length), apiKey, fetch, signal)
      campgrounds[facilities.indexOf(facility)] = { ...facility, ...summary }
    } catch (err) {
      console.warn('RIDB campsite lookup failed:', err instanceof Error ? err.name : 'Error')
      return { campgrounds, complete: false }
    }
  }
  return { campgrounds, complete: true }
}

async function fetchFromRidb(search: CampgroundSearchQuery, apiKey: string) {
  const budget = new AbortController()
  const timer = setTimeout(() => budget.abort(), RIDB_BUDGET_MS)
  try {
    const facilities = await searchFacilities(search, apiKey, fetch, budget.signal)
    return await addSummaries(facilities, search, apiKey, budget.signal)
  } finally {
    clearTimeout(timer)
  }
}

/** The federal status for a failed facilities call; anything that is not a RIDB error is rethrown. */
function failureStatus(err: unknown): 'rate-limited' | 'unavailable' {
  const known =
    err instanceof RidbRateLimitedError ||
    err instanceof RidbUnavailableError ||
    err instanceof RidbUnauthorizedError
  if (!known) throw err
  console.warn('RIDB search failed:', err.name)
  return err instanceof RidbRateLimitedError ? 'rate-limited' : 'unavailable'
}

async function findCampgrounds(search: CampgroundSearchQuery, apiKey: string): Promise<CampgroundSearchResponse> {
  const key = cacheKey(search.lat, search.lng, search.radiusMi)
  let cached: CachedCampgrounds | null = null
  let databaseDown: DatabaseUnavailableError | null = null
  try {
    cached = await readCache(key)
  } catch (err) {
    if (!(err instanceof DatabaseUnavailableError)) throw err
    databaseDown = err
  }
  if (cached && isFresh(cached)) return { campgrounds: cached.campgrounds, federal: 'ok' }

  let result: Awaited<ReturnType<typeof fetchFromRidb>>
  try {
    result = await fetchFromRidb(search, apiKey)
  } catch (err) {
    const federal = failureStatus(err)
    if (databaseDown) throw databaseDown
    return cached ? { campgrounds: cached.campgrounds, federal: 'ok' } : { campgrounds: [], federal }
  }
  if (!databaseDown) {
    try {
      await writeCache(key, result.campgrounds, result.complete)
    } catch (err) {
      if (!(err instanceof DatabaseUnavailableError)) throw err
    }
  }
  return { campgrounds: result.campgrounds, federal: 'ok' }
}

export async function getCampgrounds(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const user = await validateSession(req)
    if (!user) return error(401, 'Unauthorized')

    // The schema coerces text to numbers, so a blank lat or lng would silently become 0.
    for (const name of ['lat', 'lng']) {
      if (!req.query.get(name)?.trim()) return error(400, `${name}: required`)
    }
    const parsed = CampgroundSearchQuerySchema.safeParse({
      lat: req.query.get('lat'),
      lng: req.query.get('lng'),
      radiusMi: req.query.get('radiusMi') ?? undefined,
    })
    if (!parsed.success) return error(400, formatZodError(parsed.error))

    const apiKey = getRidbApiKey()
    const radiusMi = Math.min(parsed.data.radiusMi, RIDB_MAX_RADIUS_MI)
    const body: CampgroundSearchResponse = apiKey
      ? await findCampgrounds({ ...parsed.data, radiusMi }, apiKey)
      : { campgrounds: [], federal: 'unavailable' }
    return {
      ...json(CampgroundSearchResponseSchema.parse(body)),
      headers: { 'Cache-Control': 'private, max-age=300' },
    }
  } catch (err) {
    return fromException(err)
  }
}

app.http('getCampgrounds', { route: 'campgrounds', methods: ['GET'], authLevel: 'anonymous', handler: getCampgrounds })
