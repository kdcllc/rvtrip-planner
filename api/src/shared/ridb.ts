// RIDB (recreation.gov) client for federal campgrounds. The API key travels only in the `apikey`
// request header; no error message, log line or return value ever contains it.
import { CampgroundSchema, type Campground, type Hookup } from '../contract/campground'

const RIDB_URL = 'https://ridb.recreation.gov/api/v1'
const BOOKING_URL = 'https://www.recreation.gov/camping/campgrounds'
const FACILITIES_TIMEOUT_MS = 8_000
const CAMPSITES_TIMEOUT_MS = 5_000
const PAGE_SIZE = '50'
const CAMPING_ACTIVITY_ID = '9'

const CAMPING_TYPES: readonly string[] = ['campground', 'camping']
const RV_EQUIPMENT = /^(rv(\/motorhome)?|trailer|fifth wheel)$/i
const HOOKUP_RANK: readonly Hookup[] = ['none', 'electric', 'water-electric', 'full']

type FetchImpl = typeof fetch

export class RidbRateLimitedError extends Error {
  constructor() {
    super('RIDB rate limit reached')
    this.name = 'RidbRateLimitedError'
  }
}

export class RidbUnauthorizedError extends Error {
  constructor() {
    super('RIDB rejected the API key')
    this.name = 'RidbUnauthorizedError'
  }
}

export class RidbUnavailableError extends Error {
  constructor(reason: string) {
    super(`RIDB request failed (${reason})`)
    this.name = 'RidbUnavailableError'
  }
}

export interface CampsiteSummary {
  rvMaxLengthFt?: number
  hookups?: Hookup
}

type Row = Record<string, unknown>

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null
}

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(isRow) : []
}

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  return typeof value === 'number' ? String(value) : ''
}

// The thrown errors carry no `cause`: fetch errors may quote the request headers.
async function getRecords(
  url: string,
  apiKey: string,
  timeoutMs: number,
  fetchImpl: FetchImpl,
  signal?: AbortSignal,
): Promise<Row[]> {
  const timeout = AbortSignal.timeout(timeoutMs)
  let res: Response
  try {
    res = await fetchImpl(url, {
      headers: { apikey: apiKey, accept: 'application/json' },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
  } catch (err) {
    throw new RidbUnavailableError(err instanceof Error ? err.name : 'Error')
  }
  if (res.status === 429) throw new RidbRateLimitedError()
  if (res.status === 401 || res.status === 403) throw new RidbUnauthorizedError()
  if (!res.ok) throw new RidbUnavailableError(`status ${res.status}`)
  let body: unknown
  try {
    body = await res.json()
  } catch {
    throw new RidbUnavailableError('invalid JSON')
  }
  const data = isRow(body) ? body.RECDATA : undefined
  if (!Array.isArray(data)) throw new RidbUnavailableError('malformed response')
  return rows(data)
}

// Words that are already mixed case (McDowell) are left as they are.
function titleCase(name: string): string {
  return name.replace(/[^\s\-/(]+/g, (word) =>
    word === word.toUpperCase() || word === word.toLowerCase()
      ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
      : word,
  )
}

function toCampground(row: Row): Campground | null {
  if (!CAMPING_TYPES.includes(text(row.FacilityTypeDescription).toLowerCase())) return null
  const facilityId = text(row.FacilityID)
  const name = titleCase(text(row.FacilityName))
  const lat = Number(row.FacilityLatitude)
  const lng = Number(row.FacilityLongitude)
  // RIDB reports facilities without a location as 0,0.
  if (!facilityId || !name || (lat === 0 && lng === 0)) return null

  const reservable = typeof row.Reservable === 'boolean' ? row.Reservable : undefined
  const phone = text(row.FacilityPhone)
  const state = rows(row.FACILITYADDRESS)
    .map((address) => text(address.AddressStateCode).toUpperCase())
    .find((code) => code.length === 2)

  const parsed = CampgroundSchema.safeParse({
    id: `ridb:${facilityId}`,
    name,
    lat,
    lng,
    source: 'ridb',
    sources: ['ridb'],
    ...(state ? { state } : {}),
    ...(reservable === undefined ? {} : { reservable }),
    ...(reservable ? { bookingUrl: `${BOOKING_URL}/${encodeURIComponent(facilityId)}` } : {}),
    ...(phone ? { phone } : {}),
  })
  return parsed.success ? parsed.data : null
}

/** Federal camping facilities within `radiusMi` of a point (one page). */
export async function searchFacilities(
  { lat, lng, radiusMi }: { lat: number; lng: number; radiusMi: number },
  apiKey: string,
  fetchImpl: FetchImpl = fetch,
  signal?: AbortSignal,
): Promise<Campground[]> {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lng),
    radius: String(radiusMi),
    activity: CAMPING_ACTIVITY_ID,
    limit: PAGE_SIZE,
    full: 'true',
  })
  const records = await getRecords(
    `${RIDB_URL}/facilities?${params.toString()}`,
    apiKey,
    FACILITIES_TIMEOUT_MS,
    fetchImpl,
    signal,
  )
  return records.map(toCampground).filter((c): c is Campground => c !== null)
}

function isAffirmative(value: unknown): boolean {
  const v = text(value).toLowerCase()
  return v !== '' && !['no', 'none', 'n/a', 'na', 'false', '0'].includes(v)
}

function siteHookup(attributes: Row[]): Hookup {
  const has = (pattern: RegExp) =>
    attributes.some((a) => pattern.test(text(a.AttributeName)) && isAffirmative(a.AttributeValue))
  if (has(/full hook-?up/i)) return 'full'
  if (!has(/electric(ity)? hook-?up/i)) return 'none'
  if (!has(/water hook-?up/i)) return 'electric'
  return has(/sewer hook-?up/i) ? 'full' : 'water-electric'
}

function siteLengths(site: Row): number[] {
  const attributeLengths = rows(site.ATTRIBUTES)
    .filter((a) => /^max vehicle length$/i.test(text(a.AttributeName)))
    .map((a) => Number.parseFloat(text(a.AttributeValue)))
  const equipmentLengths = rows(site.PERMITTEDEQUIPMENT)
    .filter((e) => RV_EQUIPMENT.test(text(e.EquipmentName)))
    .map((e) => Number.parseFloat(text(e.MaxLength)))
  return [...attributeLengths, ...equipmentLengths].filter((n) => Number.isFinite(n) && n > 0)
}

/** Longest RV and best hookups across a facility's campsites (first page only). */
export async function campsiteSummary(
  facilityId: string,
  apiKey: string,
  fetchImpl: FetchImpl = fetch,
  signal?: AbortSignal,
): Promise<CampsiteSummary> {
  const sites = await getRecords(
    `${RIDB_URL}/facilities/${encodeURIComponent(facilityId)}/campsites?limit=${PAGE_SIZE}`,
    apiKey,
    CAMPSITES_TIMEOUT_MS,
    fetchImpl,
    signal,
  )
  const summary: CampsiteSummary = {}
  const lengths = sites.flatMap(siteLengths)
  if (lengths.length > 0) summary.rvMaxLengthFt = Math.max(...lengths)
  // Sites without any attributes say nothing about hookups, so they are not counted as 'none'.
  const ranks = sites
    .map((site) => rows(site.ATTRIBUTES))
    .filter((attributes) => attributes.length > 0)
    .map((attributes) => HOOKUP_RANK.indexOf(siteHookup(attributes)))
  if (ranks.length > 0) summary.hookups = HOOKUP_RANK[Math.max(...ranks)]
  return summary
}
