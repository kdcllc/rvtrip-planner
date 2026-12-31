import { formatDateRangeWithDays, formatTime } from '../../domain/trip/date'
import { formatDistance } from '../../domain/trip/distance'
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
}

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
}: StopCardProps) {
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

  return (
    <div className="stop-item" data-stop-id={stop.id}>
      <article className={`stop-card ${isCurrent ? 'stop-card--hovered' : ''}`}>
        <div className="stop-card-checkbox">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onToggleStopSelection(stop.id)}
            aria-label={`Select ${stop.label}`}
          />
        </div>

        <div>
          <h3>{stop.label}</h3>
          {stop.address ? (
            <span className="stop-address">📍 {stop.address}</span>
          ) : (
            <p className="muted">No address</p>
          )}
          <p className="dates">{hasStopDates(stop)
            ? formatDateRangeWithDays(stop.startDate, stop.endDate)
            : stop.startDate || stop.endDate
              ? formatDateRangeWithDays(
                  stop.startDate || stop.endDate,
                  stop.startDate || stop.endDate,
                )
              : 'Dates not set'}</p>
          {(stop.checkInTime || stop.checkOutTime) && (
            <p className="times">
              {stop.checkInTime && `Check-in: ${formatTime(stop.checkInTime)}`}
              {stop.checkInTime && stop.checkOutTime && ' • '}
              {stop.checkOutTime && `Check-out: ${formatTime(stop.checkOutTime)}`}
            </p>
          )}
          {(stop.distanceFromPreviousMeters || stop.estimatedFuelCost) && (
            <div className="stop-travel-info">
              {stop.distanceFromPreviousMeters && (
                <p className="travel-detail">
                  <strong>Distance:</strong> {formatDistance(stop.distanceFromPreviousMeters)}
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
                title="Check T-Mobile coverage"
              >
                📶
              </button>
            ) : null}
            {truckMapUrl && !hasTruckMapSourceUrl ? (
              <a
                className="action-icon-button"
                href={truckMapUrl}
                target="_blank"
                rel="noreferrer"
                title="Open in TruckMap"
              >
                🚚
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
          <p className={`status status-${stop.status ?? 'idle'}`}>
            {stop.status === 'geocoding' && 'Locating address'}
            {stop.status === 'ready' && 'Map ready'}
            {stop.status === 'error' && 'Could not locate'}
            {(!stop.status || stop.status === 'idle') && 'Waiting to map'}
          </p>
        </div>

        <div className="stop-actions">
          <button
            className="ghost stop-edit-button"
            type="button"
            aria-label="Edit stop"
            onClick={() => openEditDrawer(stop)}
          >
            Edit
          </button>
          <div className="stop-reorder-controls">
            <button
              className="ghost stop-reorder-button"
              type="button"
              aria-label="Move stop left"
              onClick={() => onReorderStop(stop.id, 'up')}
              disabled={!canMoveUp}
              title={canMoveUp ? 'Move left' : 'Cannot move left'}
            >
              &lt;
            </button>
            <button
              className="ghost stop-reorder-button"
              type="button"
              aria-label="Move stop right"
              onClick={() => onReorderStop(stop.id, 'down')}
              disabled={!canMoveDown}
              title={canMoveDown ? 'Move right' : 'Cannot move right'}
            >
              &gt;
            </button>
          </div>
        </div>
      </article>
      {(forecast || weatherError) && (
        <div className="stop-weather-container">
          <StopWeatherForecast
            stop={stop}
            forecast={forecast}
            error={weatherError}
          />
        </div>
      )}
    </div>
  )
}
