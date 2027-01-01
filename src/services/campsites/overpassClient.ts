// OpenStreetMap campgrounds near a point, from the public Overpass API, cached in localStorage.
import { CampgroundSchema, type Campground, type Hookup } from '@contract/campground'
import { LruTtlCache } from '../network/cache'

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter'
const REQUEST_TIMEOUT_MS = 20_000
const METERS_PER_MILE = 1609.344
const FEET_PER_METER = 3.28084
const KEY_STEPS_PER_DEGREE = 20 // 0.05 degrees
const CACHE_SIZE = 50
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days
const CACHE_STORAGE_KEY = 'tripPlanner.campgrounds.osm.cache.v1'

export class OsmUnavailableError extends Error {
  constructor(message = 'OpenStreetMap campground search is unavailable', options?: ErrorOptions) {
    super(message, options)
    this.name = 'OsmUnavailableError'
  }
}

type OsmSearch = { lat: number; lng: number; radiusMi: number }

type OverpassElement = {
  type: 'node' | 'way' | 'relation'
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  tags?: Record<string, string>
}

type PendingRequest = {
  promise: Promise<Campground[]>
  controller: AbortController
  waiting: number
}

const cache = new LruTtlCache<Campground[]>(CACHE_SIZE, CACHE_TTL_MS, CACHE_STORAGE_KEY)
const inFlight = new Map<string, PendingRequest>()

const cacheKeyFor = ({ lat, lng, radiusMi }: OsmSearch): string => {
  const round = (value: number) =>
    (Math.round(value * KEY_STEPS_PER_DEGREE) / KEY_STEPS_PER_DEGREE).toFixed(2)
  return `${round(lat)},${round(lng)},${radiusMi}`
}

const buildQuery = ({ lat, lng, radiusMi }: OsmSearch): string =>
  `[out:json][timeout:25];nwr["tourism"~"^(camp_site|caravan_site)$"]` +
  `(around:${Math.round(radiusMi * METERS_PER_MILE)},${lat},${lng});out center tags;`

const isTentOrBackcountry = (tags: Record<string, string>): boolean =>
  tags.tourism === 'camp_site' &&
  (tags.backcountry === 'yes' || (tags.caravans === 'no' && tags.motorhome === 'no'))

const maxLengthFt = (meters: string | undefined): number | undefined => {
  if (!meters || !/^\d+(\.\d+)?$/.test(meters.trim())) return undefined
  return Math.round(Number(meters) * FEET_PER_METER) || undefined
}

const hookupsFor = (tags: Record<string, string>): Hookup | undefined => {
  if (tags.power_supply !== 'yes') return undefined
  return tags.drinking_water === 'yes' ? 'water-electric' : 'electric'
}

const toCampground = (element: OverpassElement): Campground | undefined => {
  const tags = element.tags ?? {}
  const name = tags.name?.trim()
  const lat = element.lat ?? element.center?.lat
  const lng = element.lon ?? element.center?.lon
  if (!name || lat === undefined || lng === undefined || isTentOrBackcountry(tags)) return undefined

  const website = CampgroundSchema.shape.websiteUrl.safeParse(tags.website)
  return {
    id: `osm:${element.type}/${element.id}`,
    name,
    lat,
    lng,
    source: 'osm',
    sources: ['osm'],
    operator: tags.operator,
    websiteUrl: website.success ? website.data : undefined,
    phone: tags.phone,
    rvMaxLengthFt: maxLengthFt(tags.maxlength),
    hookups: hookupsFor(tags),
  }
}

/** One POST, no retries: any failure is reported as OsmUnavailableError. */
const requestCampgrounds = async (
  search: OsmSearch,
  fetchImpl: typeof fetch,
  controller: AbortController
): Promise<Campground[]> => {
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetchImpl(OVERPASS_URL, {
      method: 'POST',
      body: new URLSearchParams({ data: buildQuery(search) }),
      signal: controller.signal,
    })
    if (!response.ok) throw new OsmUnavailableError(`Overpass responded ${response.status}`)

    const body = (await response.json()) as { elements?: OverpassElement[]; remark?: string }
    // Overpass reports its own query timeout as a 200 with a remark; do not cache that.
    if (!Array.isArray(body.elements) || body.remark?.includes('runtime error')) {
      throw new OsmUnavailableError('Overpass returned an incomplete response')
    }
    return body.elements.flatMap((element) => toCampground(element) ?? [])
  } catch (error) {
    if (error instanceof OsmUnavailableError) throw error
    throw new OsmUnavailableError(undefined, { cause: error })
  } finally {
    clearTimeout(timer)
  }
}

const startRequest = (key: string, search: OsmSearch, fetchImpl: typeof fetch): PendingRequest => {
  const controller = new AbortController()
  const pending: PendingRequest = {
    controller,
    waiting: 0,
    promise: requestCampgrounds(search, fetchImpl, controller)
      .then((campgrounds) => {
        cache.set(key, campgrounds)
        return campgrounds
      })
      .finally(() => {
        if (inFlight.get(key) === pending) inFlight.delete(key)
      }),
  }
  inFlight.set(key, pending)
  return pending
}

/** Shares one request per key; it is aborted only when every caller has aborted. */
const join = (key: string, pending: PendingRequest, signal?: AbortSignal): Promise<Campground[]> => {
  pending.waiting += 1
  if (!signal) return pending.promise

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      pending.waiting -= 1
      if (pending.waiting === 0) {
        inFlight.delete(key)
        pending.controller.abort()
      }
      reject(signal.reason)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    pending.promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

export const fetchOsmCampgrounds = async (
  search: OsmSearch,
  opts: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}
): Promise<Campground[]> => {
  const { signal, fetchImpl = fetch } = opts
  signal?.throwIfAborted()

  const key = cacheKeyFor(search)
  const cached = cache.get(key)
  if (cached) return cached

  return join(key, inFlight.get(key) ?? startRequest(key, search, fetchImpl), signal)
}
