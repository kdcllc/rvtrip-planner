import type { TripStop } from '../../domain/trip/types'

/** Text alternative for the map. Counts only the stops that get a pin. */
export const mapSummary = (stops: TripStop[]): string => {
  const pinned = stops.filter((stop) => stop.location)
  if (pinned.length === 0) return 'No stops yet.'
  if (pinned.length === 1) return `Map of 1 stop: ${pinned[0].label}.`
  return `Map of ${pinned.length} stops from ${pinned[0].label} to ${pinned[pinned.length - 1].label}.`
}
