// Pure campground rules: distance, radius filter, cross-source merge and Stay fields.
import type { Campground, CampgroundSource } from '@contract/campground'
import type { TripStop } from '../trip/types'
import { bookingLink } from './bookingLinks'
import { STATE_PARKS } from './stateParks'

interface LatLng {
  lat: number
  lng: number
}

type StaySourceName = NonNullable<TripStop['source']>['name']

const EARTH_RADIUS_MI = 3958.8
const SAME_PLACE_MI = 0.5
const SOURCE_PRIORITY: Record<CampgroundSource, number> = { 'state-park': 0, ridb: 1, osm: 2 }

const toRadians = (degrees: number) => (degrees * Math.PI) / 180

/** Great-circle (haversine) distance in miles. */
export function distanceMi(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.lat - a.lat)
  const dLng = toRadians(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_MI * Math.asin(Math.min(1, Math.sqrt(h)))
}

const withDistance = (campground: Campground, center: LatLng) => ({
  ...campground,
  distanceMi: distanceMi(center, campground),
})

const byDistanceThenName = (a: Campground & { distanceMi: number }, b: Campground & { distanceMi: number }) =>
  a.distanceMi - b.distanceMi || a.name.localeCompare(b.name)

export function nearbyStateParks(
  center: LatLng,
  radiusMi: number,
  parks: readonly Campground[] = STATE_PARKS,
) {
  return parks
    .map((park) => withDistance(park, center))
    .filter((park) => park.distanceMi <= radiusMi)
    .sort(byDistanceThenName)
}

const normalizeName = (name: string) =>
  name
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .replace(/\b(state park|campground|recreation area)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const isSamePlace = (a: Campground, b: Campground) => {
  const left = normalizeName(a.name)
  const right = normalizeName(b.name)
  if (!left || !right) return false
  return (left.includes(right) || right.includes(left)) && distanceMi(a, b) <= SAME_PLACE_MI
}

const byPriority = (a: CampgroundSource, b: CampgroundSource) => SOURCE_PRIORITY[a] - SOURCE_PRIORITY[b]

/** Keeps every field of `primary` and fills the ones it lacks from `other`. */
const absorb = (primary: Campground, other: Campground): Campground => {
  const defined = Object.fromEntries(
    Object.entries(primary).filter(([, value]) => value !== undefined),
  )
  const [first, ...rest] = primary.sources
  const added = other.sources.filter((source) => !primary.sources.includes(source))
  const sources: Campground['sources'] = [first, ...rest, ...added]
  sources.sort(byPriority)
  return { ...other, ...(defined as Campground), sources }
}

/** Merges results describing the same place; the highest-priority source leads. */
export function mergeCampgrounds(lists: Campground[][], center: LatLng) {
  const ranked = lists.flat().sort((a, b) => byPriority(a.source, b.source))
  const merged: Campground[] = []

  for (const campground of ranked) {
    const index = merged.findIndex((existing) => isSamePlace(existing, campground))
    if (index === -1) merged.push(campground)
    else merged[index] = absorb(merged[index], campground)
  }

  return merged.map((campground) => withDistance(campground, center)).sort(byDistanceThenName)
}

const staySourceName = ({ sources, state }: Campground): StaySourceName => {
  if (sources.includes('state-park')) {
    if (state === 'SC') return 'SC State Parks'
    if (state === 'NC') return 'NC State Parks'
  }
  return sources.includes('ridb') ? 'Recreation.gov' : 'Other'
}

export function stayFieldsFor(campground: Campground): {
  sourceName: StaySourceName
  sourceUrl: string
} {
  return { sourceName: staySourceName(campground), sourceUrl: bookingLink(campground) ?? '' }
}
