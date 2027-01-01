// Booking deep link and booking-window note for a campground. Dates are ISO YYYY-MM-DD.
import type { Campground } from '@contract/campground'

const MS_PER_DAY = 86_400_000

export function bookingLink(campground: Campground): string | null {
  if (campground.bookingUrl) return campground.bookingUrl
  const ridbId = /^ridb:(.+)$/.exec(campground.id)?.[1]
  if (ridbId) return `https://www.recreation.gov/camping/campgrounds/${ridbId}`
  return campground.websiteUrl ?? null
}

/** Same day of month `months` later, clamped to the end of a shorter month. */
const addMonths = (isoDate: string, months: number) => {
  const [year, month, day] = isoDate.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay)))
    .toISOString()
    .slice(0, 10)
}

/** Nights between the two dates; 0 when either is missing or the range is empty. */
const countNights = (arrival?: string, departure?: string) => {
  if (!arrival || !departure) return 0
  const nights = Math.round((Date.parse(departure) - Date.parse(arrival)) / MS_PER_DAY)
  return nights > 0 ? nights : 0
}

const pluralize = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`

/** User-facing booking note; '' when there is nothing to say. */
export function bookingNote(
  campground: Campground,
  arrival: string | undefined,
  departure: string | undefined,
  today: string,
): string {
  const { monthsAhead, maxNights } = campground.bookingWindow ?? {}
  const nights = countNights(arrival, departure)
  const parts: string[] = []

  if (nights) parts.push(pluralize(nights, 'night'))
  if (monthsAhead !== undefined) {
    parts.push(`Bookings open ${pluralize(monthsAhead, 'month')} ahead`)
    if (arrival && arrival > addMonths(today, monthsAhead)) {
      parts.push('Warning: your arrival date is not open yet')
    }
  }
  if (maxNights !== undefined && nights > maxNights) {
    parts.push(`Warning: Max ${pluralize(maxNights, 'night')} per stay`)
  }

  return parts.join('. ')
}
