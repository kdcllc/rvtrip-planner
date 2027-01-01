import type { TripStop } from '../../domain/trip/types'
import { hasStopDates } from '../../domain/trip/stopFields'

const LINE_STYLE = 'margin: 0 0 4px 0; font-size: 0.9em;'
const MUTED_LINE_STYLE = `${LINE_STYLE} color: #666;`
const BLOCK_STYLE = 'font-size: 0.9em; color: #666; margin-top: 8px;'

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  style: string,
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  if (style) node.style.cssText = style
  if (text !== undefined) node.textContent = text
  return node
}

// The T00:00:00 suffix parses as local time; a bare YYYY-MM-DD parses as UTC.
const formatLocalDate = (date: string): string => new Date(`${date}T00:00:00`).toLocaleDateString()

/** Popup body for a stop marker. Stop text only ever enters the DOM as text nodes. */
export const buildStopPopupContent = (stop: TripStop): HTMLElement => {
  const dateRange = hasStopDates(stop)
    ? `${formatLocalDate(stop.startDate)} – ${formatLocalDate(stop.endDate)}`
    : 'Dates not set'

  const checkIn = stop.checkInTime ? `Check-in: ${stop.checkInTime}` : ''
  const checkOut = stop.checkOutTime ? `Check-out: ${stop.checkOutTime}` : ''
  const timeRange = [checkIn, checkOut].filter(Boolean).join(' • ')

  const distance = stop.distanceFromPreviousMeters
    ? `${(stop.distanceFromPreviousMeters / 1609.34).toFixed(1)} mi`
    : ''
  const fuelCost = stop.estimatedFuelCost
    ? `$${stop.estimatedFuelCost.toFixed(2)}`
    : ''
  const travelInfo = [distance, fuelCost].filter(Boolean).join(' • ')

  const root = element('div', 'font-family: Arial, sans-serif; padding: 8px; max-width: 280px;')

  const heading = element('h3', 'margin: 0 0 4px 0; font-size: 1.1em;')
  const title = element(
    'button',
    'padding: 0; border: 0; background: transparent; cursor: pointer; color: #0066cc; text-decoration: underline; font: inherit; text-align: left;',
    stop.label,
  )
  title.type = 'button'
  title.setAttribute('data-stop-nav-id', stop.id)
  heading.append(title)

  const dates = element('p', LINE_STYLE)
  dates.append(element('strong', '', dateRange))

  root.append(
    heading,
    element('p', 'margin: 0 0 4px 0; font-size: 0.75em; color: #999;', 'Click title to view in the itinerary'),
    element('p', MUTED_LINE_STYLE, stop.address),
    dates,
  )
  if (timeRange) root.append(element('p', LINE_STYLE, timeRange))
  if (travelInfo) root.append(element('p', MUTED_LINE_STYLE, travelInfo))

  if (stop.source) {
    const source = element('div', BLOCK_STYLE)
    source.append(element('strong', '', stop.source.name))
    if (stop.source.siteType) {
      source.append(element('br', ''), `Type: ${stop.source.siteType}`)
    }
    root.append(source)
  }
  if (stop.note) {
    root.append(element('div', `${BLOCK_STYLE} font-style: italic;`, stop.note))
  }

  return root
}
