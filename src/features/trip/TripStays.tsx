import { useMemo } from 'react'
import { buildStays } from '../../domain/trip/stays'
import type { TripStop } from '../../domain/trip/types'
import './TripStays.css'

type TripStaysProps = {
  stops: TripStop[]
  currentStopId: string | null
  onStopClick: (stopId: string) => void
  onStopPreview?: (stopId: string | null) => void
}

const formatDay = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })

const formatSpan = (startDate: string, endDate: string) => {
  if (startDate === endDate) return formatDay(startDate)
  const end =
    startDate.slice(0, 7) === endDate.slice(0, 7)
      ? String(Number(endDate.slice(8)))
      : formatDay(endDate)
  return `${formatDay(startDate)} – ${end}`
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`

export function TripStays({
  stops,
  currentStopId,
  onStopClick,
  onStopPreview,
}: TripStaysProps) {
  const { rows, totalNights, placeCount, undated } = useMemo(
    () => buildStays(stops),
    [stops]
  )
  const longest = Math.max(1, ...rows.map((row) => (row.kind === 'stay' ? row.nights : 0)))

  const rowProps = (stopId: string) => ({
    type: 'button' as const,
    'aria-current': currentStopId === stopId ? ('true' as const) : undefined,
    onClick: () => onStopClick(stopId),
    onMouseEnter: () => onStopPreview?.(stopId),
    onMouseLeave: () => onStopPreview?.(null),
    onFocus: () => onStopPreview?.(stopId),
    onBlur: () => onStopPreview?.(null),
  })

  return (
    <div className="trip-stays">
      <h3 className="trip-stays-header">
        Stays · {plural(totalNights, 'night')} · {plural(placeCount, 'place')}
      </h3>
      <ol className="trip-stays-list">
        {rows.map((row) => {
          if (row.kind === 'gap') {
            return (
              <li key={`gap-${row.startDate}`} className="trip-stays-gap">
                <span aria-hidden="true">⚠ </span>
                {plural(row.nights, 'night')} not planned · {formatSpan(row.startDate, row.endDate)}
              </li>
            )
          }
          const overlapNote = row.overlap ? (
            <span className="trip-stays-overlap">Overlaps previous stay</span>
          ) : null
          return (
            <li key={row.id}>
              {row.kind === 'drive-through' ? (
                <button className="trip-stays-row trip-stays-row--drive" {...rowProps(row.id)}>
                  Drive-through · {row.label} · {formatDay(row.startDate)}
                  {overlapNote}
                </button>
              ) : (
                <button className="trip-stays-row" {...rowProps(row.id)}>
                  <span className="trip-stays-dates">{formatSpan(row.startDate, row.endDate)}</span>
                  <span className="trip-stays-nights">{plural(row.nights, 'night')}</span>
                  <span className="trip-stays-name">{row.label}</span>
                  <span
                    className="trip-stays-bar"
                    aria-hidden="true"
                    style={{ width: `${(row.nights / longest) * 100}%` }}
                  />
                  {overlapNote}
                </button>
              )}
            </li>
          )
        })}
      </ol>
      {undated.length > 0 ? (
        <>
          <h4 className="trip-stays-undated-title">Dates not set</h4>
          <ul className="trip-stays-list">
            {undated.map((stop) => (
              <li key={stop.id}>
                <button className="trip-stays-row" {...rowProps(stop.id)}>
                  <span className="trip-stays-name">{stop.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}
