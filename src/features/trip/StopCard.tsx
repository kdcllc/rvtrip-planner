import { useId, useRef, useState, type MouseEvent } from 'react'
import { Icon } from '../../components/common/Icon'
import { formatDateRangeWithDays, formatTime } from '../../domain/trip/date'
import { formatDistance, formatDuration } from '../../domain/trip/distance'
import { StopWeatherForecast } from '../weather/StopWeatherForecast'
import type { StopForecast } from '../../domain/weather/types'
import type { TripStop } from '../../domain/trip/types'
import { hasStopDates } from '../../domain/trip/stopFields'
import { buildTruckMapPlaceUrl } from '../../utils/truckMapUrl'
import { STARTING_POINT_LABEL } from './stopFormMapping'

type StopCardProps = {
  stops: TripStop[]
  index: number
  isCurrent: boolean
  isSelected: boolean
  forecast?: StopForecast
  weatherError?: string
  onToggleStopSelection: (stopId: string) => void
  onReorderStop: (stopId: string, direction: 'up' | 'down') => void
  openEditDrawer: (stop: TripStop) => void
  /** Shows the Campgrounds action on stops with a location. */
  onFindCampgrounds?: (stopId: string) => void
  onCurrentStopChange?: (stopId: string | null) => void
  onSelectStop?: (stopId: string) => void
  onPreviewStop?: (stopId: string | null) => void
}

const MS_PER_DAY = 24 * 60 * 60 * 1000

/** Clicks on these never count as a click on the row body. */
const ROW_CLICK_IGNORE = 'button, a, input, label, [data-stop-details]'

const STATUS_TEXT = {
  geocoding: 'Locating address',
  ready: 'Map ready',
  error: 'Could not locate',
  idle: 'Waiting to map',
} as const

const openCoverageMap = async (addressText: string) => {
  const trimmedAddress = addressText.trim()
  if (!trimmedAddress) {
    return
  }

  try {
    await navigator.clipboard.writeText(trimmedAddress)
  } catch {
    // If clipboard access is denied, still open the map.
  }

  window.open(
    'https://www.t-mobile.com/coverage/coverage-map',
    '_blank',
    'noopener,noreferrer'
  )
}

const formatStopDates = (stop: TripStop) => {
  if (hasStopDates(stop)) {
    return formatDateRangeWithDays(stop.startDate, stop.endDate)
  }
  const onlyDate = stop.startDate || stop.endDate
  return onlyDate ? formatDateRangeWithDays(onlyDate, onlyDate) : 'Dates not set'
}

const formatNights = (stop: TripStop) => {
  if (!hasStopDates(stop)) return null
  const nights = Math.round(
    (Date.parse(stop.endDate) - Date.parse(stop.startDate)) / MS_PER_DAY
  )
  if (!(nights >= 0)) return null
  return `${nights} night${nights === 1 ? '' : 's'}`
}

/** Shown under the same conditions as the full forecast. */
function WeatherChip({
  stop,
  forecast,
  error,
}: {
  stop: TripStop
  forecast?: StopForecast
  error?: string
}) {
  if (!hasStopDates(stop) || stop.status !== 'ready') return null
  if (error) return <span className="stop-badge form-error">{error}</span>
  if (!forecast || forecast.days.length === 0) return null

  const low = Math.round(Math.min(...forecast.days.map((day) => day.min)))
  const high = Math.round(Math.max(...forecast.days.map((day) => day.max)))
  return (
    <span className="stop-badge stop-weather-chip">
      <Icon name="sun" size={14} />
      {`${low}–${high}°F`}
    </span>
  )
}

export function StopCard({
  stops,
  index,
  isCurrent,
  isSelected,
  forecast,
  weatherError,
  onToggleStopSelection,
  onReorderStop,
  openEditDrawer,
  onFindCampgrounds,
  onCurrentStopChange,
  onSelectStop,
  onPreviewStop,
}: StopCardProps) {
  const [isExpanded, setIsExpanded] = useState(false)
  const detailsId = useId()
  const editButtonRef = useRef<HTMLButtonElement>(null)
  const stop = stops[index]
  const isStartingPoint = stop.label === STARTING_POINT_LABEL
  const isLast = index === stops.length - 1
  const canMoveUp =
    index > 0 &&
    (stops[index - 1].label === STARTING_POINT_LABEL) === isStartingPoint
  const canMoveDown =
    !isLast &&
    (stops[index + 1].label === STARTING_POINT_LABEL) === isStartingPoint
  const truckMapUrl = buildTruckMapPlaceUrl(stop.address)
  const hasTruckMapSourceUrl =
    Boolean(stop.source?.url) && stop.source?.url === truckMapUrl
  const nights = formatNights(stop)
  const status = stop.status ?? 'idle'

  const openStop = () => {
    onCurrentStopChange?.(stop.id)
    onSelectStop?.(stop.id)
    openEditDrawer(stop)
  }

  const handleRowClick = (event: MouseEvent<HTMLElement>) => {
    if ((event.target as Element).closest(ROW_CLICK_IGNORE)) return
    // The drawer returns focus to whatever was focused when it opened.
    editButtonRef.current?.focus()
    openStop()
  }

  // 0 means unknown: routing stores "0s" when the provider returns no duration.
  const driveTime =
    stop.durationFromPreviousSeconds && stop.durationFromPreviousSeconds > 0
      ? formatDuration(stop.durationFromPreviousSeconds)
      : null

  return (
    <li
      className="stop-item"
      data-stop-id={stop.id}
      aria-current={isCurrent ? 'true' : undefined}
    >
      {index > 0 && stop.distanceFromPreviousMeters ? (
        <p className="stop-leg">
          <Icon name="route" size={16} />
          {`Drive ${formatDistance(stop.distanceFromPreviousMeters)}${driveTime ? ` · ${driveTime}` : ''}`}
        </p>
      ) : null}
      <span className="stop-marker">{index + 1}</span>
      {/* Keyboard users open the stop with the Edit button. */}
      <article
        className={`stop-card ${isCurrent ? 'stop-card--hovered' : ''}`}
        onClick={handleRowClick}
        onPointerEnter={() => onPreviewStop?.(stop.id)}
        onPointerLeave={() => onPreviewStop?.(null)}
        onFocus={() => onPreviewStop?.(stop.id)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            onPreviewStop?.(null)
          }
        }}
      >
        <div className="stop-row">
          <label className="stop-card-checkbox">
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => onToggleStopSelection(stop.id)}
              aria-label={`Select ${stop.label}`}
            />
          </label>

          <div className="stop-summary">
            <h3>{stop.label}</h3>
            <p className="dates">{formatStopDates(stop)}</p>
            <div className="stop-badges">
              {nights ? <span className="stop-badge">{nights}</span> : null}
              <WeatherChip stop={stop} forecast={forecast} error={weatherError} />
              {stop.nightlyCost != null ? (
                <span className="stop-badge">{`$${stop.nightlyCost.toFixed(2)}/night`}</span>
              ) : null}
              <span className={`stop-badge status-${status}`}>{STATUS_TEXT[status]}</span>
              {!stop.address ? <span className="stop-badge">No address</span> : null}
            </div>
          </div>
        </div>

        <div className="stop-actions">
          <button
            className="ghost stop-details-toggle"
            type="button"
            aria-expanded={isExpanded}
            aria-controls={detailsId}
            aria-label={`Details for ${stop.label}`}
            onClick={() => setIsExpanded((open) => !open)}
          >
            Details
            <Icon name={isExpanded ? 'chevron-up' : 'chevron-down'} size={16} />
          </button>
          {onFindCampgrounds && stop.location ? (
            <button
              className="ghost stop-icon-button"
              type="button"
              data-campgrounds-button
              aria-label={`Find campgrounds near ${stop.label}`}
              title="Campgrounds"
              onClick={() => onFindCampgrounds(stop.id)}
            >
              <Icon name="map" />
            </button>
          ) : null}
          <button
            className="ghost stop-icon-button"
            type="button"
            aria-label="Move stop up"
            onClick={() => onReorderStop(stop.id, 'up')}
            disabled={!canMoveUp}
            title={canMoveUp ? 'Move up' : 'Cannot move up'}
          >
            <Icon name="chevron-up" />
          </button>
          <button
            className="ghost stop-icon-button"
            type="button"
            aria-label="Move stop down"
            onClick={() => onReorderStop(stop.id, 'down')}
            disabled={!canMoveDown}
            title={canMoveDown ? 'Move down' : 'Cannot move down'}
          >
            <Icon name="chevron-down" />
          </button>
          <button
            ref={editButtonRef}
            className="ghost stop-icon-button"
            type="button"
            aria-label="Edit stop"
            title="Edit stop"
            onClick={openStop}
          >
            <Icon name="edit" />
          </button>
        </div>

        <div
          id={detailsId}
          className="stop-details"
          data-stop-details
          hidden={!isExpanded}
        >
          {isExpanded ? (
            <>
              {stop.address ? (
                <span className="stop-address">{stop.address}</span>
              ) : (
                <p className="muted">No address</p>
              )}
              {(stop.checkInTime || stop.checkOutTime) && (
                <p className="times">
                  {stop.checkInTime && `Check-in: ${formatTime(stop.checkInTime)}`}
                  {stop.checkInTime && stop.checkOutTime && ' • '}
                  {stop.checkOutTime && `Check-out: ${formatTime(stop.checkOutTime)}`}
                </p>
              )}
              {(stop.distanceFromPreviousMeters || stop.estimatedFuelCost || driveTime) && (
                <div className="stop-travel-info">
                  {stop.distanceFromPreviousMeters && (
                    <p className="travel-detail">
                      <strong>Distance:</strong> {formatDistance(stop.distanceFromPreviousMeters)}
                    </p>
                  )}
                  {driveTime && (
                    <p className="travel-detail">
                      <strong>Drive time:</strong> {driveTime}
                    </p>
                  )}
                  {stop.estimatedFuelCost !== undefined && stop.estimatedFuelCost > 0 && (
                    <p className="travel-detail">
                      <strong>Est. Fuel Cost:</strong> ${stop.estimatedFuelCost.toFixed(2)}
                    </p>
                  )}
                </div>
              )}
              <div className="stop-action-buttons">
                {stop.address ? (
                  <button
                    className="action-icon-button"
                    type="button"
                    onClick={() => void openCoverageMap(stop.address)}
                    aria-label="Check T-Mobile coverage"
                    title="Check T-Mobile coverage"
                  >
                    <Icon name="map" />
                  </button>
                ) : null}
                {truckMapUrl && !hasTruckMapSourceUrl ? (
                  <a
                    className="action-icon-button"
                    href={truckMapUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open in TruckMap"
                    title="Open in TruckMap"
                  >
                    <Icon name="truck" />
                  </a>
                ) : null}
              </div>
              {(stop.source || stop.manualEntry) && (
                <div className="source-info-group">
                  <div className="source-header">
                    {stop.source ? (
                      <span className="source-badge">{stop.source.name}</span>
                    ) : null}
                    {stop.manualEntry ? (
                      <span className="source-badge manual-badge">Manual</span>
                    ) : null}
                    {stop.source?.url ? (
                      <a
                        className="source-link"
                        href={stop.source.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View listing
                      </a>
                    ) : null}
                  </div>
                  {stop.source?.siteType ? (
                    <p className="source-detail">Type: {stop.source.siteType}</p>
                  ) : null}
                </div>
              )}
              {stop.note ? <p className="stop-note">{stop.note}</p> : null}
              {(forecast || weatherError) && (
                <div className="stop-weather-container">
                  <StopWeatherForecast
                    stop={stop}
                    forecast={forecast}
                    error={weatherError}
                  />
                </div>
              )}
            </>
          ) : null}
        </div>
      </article>
    </li>
  )
}
