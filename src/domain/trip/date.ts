import type { TripStop } from './types'

export const formatDateRange = (startDate: string, endDate: string) => {
  if (!startDate || !endDate) {
    return 'Dates not set'
  }

  const start = new Date(`${startDate}T00:00:00`)
  const end = new Date(`${endDate}T00:00:00`)

  return `${start.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })} - ${end.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })}`
}

const formatDate = (date: string) => {
  const normalized = new Date(`${date}T00:00:00`)
  return normalized.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

/**
 * Formats a date range with day-of-week for each date
 * For single-day ranges (startDate === endDate), returns only the single date with day-of-week
 * For multi-day ranges, returns "Weekday, Mon Day - Weekday, Mon Day" format
 * @param startDate - Start date in YYYY-MM-DD format
 * @param endDate - End date in YYYY-MM-DD format
 * @returns Formatted date range with day-of-week (e.g., "Sat, Mar 15 - Sun, Mar 17" or "Sat, Mar 15")
 */
export const formatDateRangeWithDays = (startDate: string, endDate: string) => {
  if (!startDate || !endDate) {
    return 'Dates not set'
  }

  const start = formatDate(startDate)
  const end = formatDate(endDate)

  // For single-day stays, return just one date
  if (startDate === endDate) {
    return start
  }

  return `${start} - ${end}`
}

/**
 * Formats a 24-hour time string (HH:mm) to 12-hour format with AM/PM
 * @param timeString - Time in 24-hour format (e.g., "14:00")
 * @returns Time in 12-hour format with AM/PM (e.g., "2:00 PM")
 */
export const formatTime = (timeString: string): string => {
  if (!timeString) {
    return ''
  }

  const [hoursStr, minutesStr] = timeString.split(':')
  const hours = parseInt(hoursStr, 10)
  const minutes = parseInt(minutesStr, 10)

  if (isNaN(hours) || isNaN(minutes)) {
    return timeString
  }

  const period = hours >= 12 ? 'PM' : 'AM'
  const displayHours = hours === 0 ? 12 : hours > 12 ? hours - 12 : hours
  const displayMinutes = minutes.toString().padStart(2, '0')

  return `${displayHours}:${displayMinutes} ${period}`
}

/**
 * Calculate the number of days between two stops (gap days)
 * @param stop1EndDate - End date of first stop (YYYY-MM-DD)
 * @param stop2StartDate - Start date of second stop (YYYY-MM-DD)
 * @returns Number of gap days (0 or positive integer)
 */
export const getDaysBetweenStops = (
  stop1EndDate: string,
  stop2StartDate: string
): number => {
  if (!stop1EndDate || !stop2StartDate) {
    return 0
  }

  const end1 = new Date(`${stop1EndDate}T00:00:00`)
  const start2 = new Date(`${stop2StartDate}T00:00:00`)
  const gapMs = start2.getTime() - end1.getTime()
  const gapDays = Math.round(gapMs / (1000 * 60 * 60 * 24))

  return Math.max(0, gapDays)
}

const padDatePart = (value: number) => value.toString().padStart(2, '0')

const toLocalDateKey = (referenceDate: Date) => {
  return `${referenceDate.getFullYear()}-${padDatePart(referenceDate.getMonth() + 1)}-${padDatePart(referenceDate.getDate())}`
}

const compareTripStopDates = (left: TripStop, right: TripStop) => {
  const startDateComparison = left.startDate.localeCompare(right.startDate)
  if (startDateComparison !== 0) {
    return startDateComparison
  }

  return left.endDate.localeCompare(right.endDate)
}

const isDatedStop = (stop: TripStop) => Boolean(stop.startDate && stop.endDate)

export const getRelevantStopForDate = (
  stops: TripStop[],
  now: Date
): TripStop | null => {
  const datedStops = stops.filter(isDatedStop).slice().sort(compareTripStopDates)
  if (datedStops.length === 0) {
    return null
  }

  const referenceDateKey = toLocalDateKey(now)

  const currentStop = datedStops.find(
    (stop: TripStop) => stop.startDate <= referenceDateKey && stop.endDate >= referenceDateKey
  )
  if (currentStop) {
    return currentStop
  }

  const upcomingStop = datedStops.find((stop: TripStop) => stop.startDate > referenceDateKey)
  if (upcomingStop) {
    return upcomingStop
  }

  return datedStops[datedStops.length - 1]
}

export const getRelevantStopIdForDate = (
  stops: TripStop[],
  now: Date
) => {
  return getRelevantStopForDate(stops, now)?.id ?? null
}
