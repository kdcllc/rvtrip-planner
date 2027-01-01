import { getDaysBetweenStops } from './date'
import type { TripStop } from './types'

type StopRow = {
  kind: 'stay' | 'drive-through'
  id: string
  label: string
  startDate: string
  endDate: string
  nights: number
  overlap: boolean
}

type GapRow = {
  kind: 'gap'
  startDate: string
  endDate: string
  nights: number
}

type StayRow = StopRow | GapRow

export type Stays = {
  rows: StayRow[]
  /** Planned nights; a night covered by overlapping stays counts once. */
  totalNights: number
  placeCount: number
  undated: TripStop[]
}

export const buildStays = (stops: TripStop[]): Stays => {
  const dated = stops
    .filter((stop) => stop.startDate && stop.endDate)
    .sort(
      (a, b) =>
        a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate)
    )
  const rows: StayRow[] = []
  let totalNights = 0
  let placeCount = 0
  // Latest departure so far, so a stop nested in a long stay causes no false gap
  let coveredUntil = ''

  for (const { id, label, startDate, endDate } of dated) {
    const gapNights = getDaysBetweenStops(coveredUntil, startDate)
    if (gapNights > 0) {
      rows.push({ kind: 'gap', startDate: coveredUntil, endDate: startDate, nights: gapNights })
    }

    const nights = getDaysBetweenStops(startDate, endDate)
    const overlap = startDate < coveredUntil
    rows.push({
      kind: nights > 0 ? 'stay' : 'drive-through',
      id,
      label,
      startDate,
      endDate,
      nights,
      overlap,
    })

    if (nights > 0) placeCount += 1
    totalNights += getDaysBetweenStops(overlap ? coveredUntil : startDate, endDate)
    if (endDate > coveredUntil) coveredUntil = endDate
  }

  return {
    rows,
    totalNights,
    placeCount,
    undated: stops.filter((stop) => !stop.startDate || !stop.endDate),
  }
}
