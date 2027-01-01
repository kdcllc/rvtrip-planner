import './TripSummaryCard.css'
import { useId, useState } from 'react'
import { Icon } from '../../components/common/Icon'
import type { IconName } from '../../components/common/Icon'
import { formatDistance } from '../../domain/trip/distance'
import type { useTripFuelPricing } from './useTripFuelPricing'
import type { useTripTotals } from './useTripTotals'

type TripSummaryCardProps = {
  stopCount: number
  hasTrip: boolean
  totals: ReturnType<typeof useTripTotals>
  pricing: ReturnType<typeof useTripFuelPricing>
  onManageVehicles: () => void
  /** When true, the trip's vehicle cannot be changed. */
  vehicleLocked?: boolean
}

type ChipProps = { icon: IconName; value: string | number; label: string; note?: string }

function Chip({ icon, value, label, note }: ChipProps) {
  return (
    <div className="trip-summary-chip">
      <Icon name={icon} size={16} />
      <strong>{value}</strong>
      <span>{label}</span>
      {note && <span>{note}</span>}
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="trip-summary-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

export function TripSummaryCard({
  stopCount,
  hasTrip,
  totals,
  pricing,
  onManageVehicles,
  vehicleLocked = false,
}: TripSummaryCardProps) {
  const {
    tripTotalFuelCost,
    tripTotalDistanceMeters,
    tripTotalActualCost,
    tripTotalActualGasCost,
    tripTotalActualFoodCost,
    tripTotalActualMiscCost,
    tripFuelDelta,
    formatDeltaCurrency,
  } = totals
  const {
    garage,
    selectedTripVehicleId,
    setTripVehicle,
    fuelPriceBasisLabel,
    usesDefaultFuelPrice,
  } = pricing
  const [detailsOpen, setDetailsOpen] = useState(false)
  const detailsId = useId()
  return (
    <div className="trip-summary">
      <div className="trip-summary-chips">
        <Chip icon="list" value={stopCount} label="Stops" />
        <Chip
          icon="route"
          value={tripTotalDistanceMeters > 0 ? formatDistance(tripTotalDistanceMeters) : 'N/A'}
          label="Total Distance"
        />
        <Chip
          icon="fuel"
          value={
            tripTotalFuelCost > 0 ? `$${tripTotalFuelCost.toFixed(2)}` : 'Data not available'
          }
          label="Estimated Fuel Cost"
          // Locked costs are the owner's saved ones, so today's default price did not make them.
          note={
            !vehicleLocked && tripTotalFuelCost > 0 && usesDefaultFuelPrice
              ? 'Estimated with a default price'
              : undefined
          }
        />
      </div>
      {hasTrip && (
        <div className="trip-summary-vehicle">
          <label htmlFor="trip-vehicle-select">Vehicle</label>
          <div className="trip-summary-vehicle-controls">
            <select
              id="trip-vehicle-select"
              aria-label="Vehicle for this trip"
              value={selectedTripVehicleId}
              disabled={vehicleLocked}
              onChange={(e) => setTripVehicle(e.target.value)}
            >
              {garage.vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {(v.name || 'Unnamed vehicle') +
                    (v.id === garage.defaultVehicleId ? ' (default)' : '')}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Manage vehicles"
              onClick={onManageVehicles}
            >
              Manage
            </button>
          </div>
          {vehicleLocked && <small>Locked while editing another user's trip</small>}
        </div>
      )}
      <button
        type="button"
        className="trip-summary-disclosure"
        aria-expanded={detailsOpen}
        aria-controls={detailsOpen ? detailsId : undefined}
        onClick={() => setDetailsOpen((open) => !open)}
      >
        Trip details
        <Icon name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={16} />
      </button>
      {detailsOpen && (
        <div id={detailsId} className="trip-summary-details">
          <Detail label="Maps" value="OpenStreetMap" />
          <Detail label="Weather" value="Hybrid (NOAA+Climate)" />
          {/* Locked costs are the owner's saved ones, so current prices are not their basis. */}
          {!vehicleLocked && tripTotalFuelCost > 0 && fuelPriceBasisLabel && (
            <Detail label="Fuel price basis" value={fuelPriceBasisLabel} />
          )}
          <Detail label="Actual Stop Expenses" value={`$${tripTotalActualCost.toFixed(2)}`} />
          <Detail label="Actual Gas" value={`$${tripTotalActualGasCost.toFixed(2)}`} />
          <Detail label="Actual Food" value={`$${tripTotalActualFoodCost.toFixed(2)}`} />
          <Detail label="Actual Misc" value={`$${tripTotalActualMiscCost.toFixed(2)}`} />
          <Detail label="Fuel Delta (Est vs Actual)" value={formatDeltaCurrency(tripFuelDelta)} />
        </div>
      )}
    </div>
  )
}
