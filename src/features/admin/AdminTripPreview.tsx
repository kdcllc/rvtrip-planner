import {
  calculateNights,
  calculateTripTotalAccommodationCost,
  calculateTripTotalActualCost,
} from '../../domain/trip/costCalculation'
import { formatDateRange, formatDateRangeWithDays, formatTime } from '../../domain/trip/date'
import { formatDistance } from '../../domain/trip/distance'
import type { Trip } from '../../domain/trip/types'

const money = (value: number) => `$${value.toFixed(2)}`

const withTime = (label: string, time: string | undefined) =>
  time ? `${label} ${formatTime(time)}` : null

/** Read-only view of a trip. */
export function AdminTripPreview({ trip }: { trip: Trip }) {
  const { stops } = trip
  const dates = stops.flatMap((s) => [s.startDate, s.endDate]).filter(Boolean)
  dates.sort()
  const firstDate = dates[0] ?? ''
  const lastDate = dates[dates.length - 1] ?? ''
  const nights = stops.reduce((sum, s) => sum + calculateNights(s.startDate, s.endDate), 0)
  const distance = stops.reduce((sum, s) => sum + (s.distanceFromPreviousMeters ?? 0), 0)
  const fuel = stops.reduce((sum, s) => sum + (s.estimatedFuelCost ?? 0), 0)

  return (
    <section className="admin-preview" aria-label={`Preview of ${trip.name}`}>
      <h3>{trip.name}</h3>
      <p className="admin-muted">{formatDateRange(firstDate, lastDate)}</p>
      {stops.length === 0 ? (
        <p>This trip has no stops.</p>
      ) : (
        <ol className="admin-list">
          {stops.map((stop) => (
            <li key={stop.id} className="admin-row">
              <strong>{stop.label}</strong>
              <p>{stop.address}</p>
              <p className="admin-muted">
                {[
                  formatDateRangeWithDays(stop.startDate, stop.endDate),
                  withTime('Check-in', stop.checkInTime),
                  withTime('Check-out', stop.checkOutTime),
                  `Nights: ${calculateNights(stop.startDate, stop.endDate)}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <p className="admin-muted">
                From previous: {formatDistance(stop.distanceFromPreviousMeters)} · Lodging{' '}
                {money(calculateTripTotalAccommodationCost([stop]))} · Est. fuel{' '}
                {money(stop.estimatedFuelCost ?? 0)} · Actual{' '}
                {money(calculateTripTotalActualCost([stop]))}
              </p>
            </li>
          ))}
        </ol>
      )}
      <dl className="admin-preview-totals">
        <dt>Stops</dt>
        <dd>{stops.length}</dd>
        <dt>Nights</dt>
        <dd>{nights}</dd>
        <dt>Total distance</dt>
        <dd>{distance > 0 ? formatDistance(distance) : 'N/A'}</dd>
        <dt>Lodging</dt>
        <dd>{money(calculateTripTotalAccommodationCost(stops))}</dd>
        <dt>Estimated fuel</dt>
        <dd>{money(fuel)}</dd>
        <dt>Actual expenses</dt>
        <dd>{money(calculateTripTotalActualCost(stops))}</dd>
      </dl>
    </section>
  )
}
