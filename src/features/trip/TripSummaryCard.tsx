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
  const { garage, selectedTripVehicleId, setTripVehicle, fuelPriceBasisLabel } = pricing
  return (
    <div className="hero-card">
      <div className="hero-card-row">
        <span>Stops</span>
        <strong>{stopCount}</strong>
      </div>
      <div className="hero-card-row">
        <span>Maps</span>
        <strong>OpenStreetMap</strong>
      </div>
      <div className="hero-card-row">
        <span>Weather</span>
        <strong>Hybrid (NOAA+Climate)</strong>
      </div>
      <div className="hero-card-row">
        <span>Total Distance</span>
        <strong>
          {tripTotalDistanceMeters > 0 ? formatDistance(tripTotalDistanceMeters) : 'N/A'}
        </strong>
      </div>
      <div className="hero-card-row">
        <span>Estimated Fuel Cost</span>
        <strong>
          {tripTotalFuelCost > 0 ? `$${tripTotalFuelCost.toFixed(2)}` : 'Data not available'}
        </strong>
      </div>
      {hasTrip && (
        <div className="hero-card-row hero-card-vehicle-row">
          <label htmlFor="trip-vehicle-select">Vehicle</label>
          <div className="hero-card-vehicle-controls">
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
      {/* Locked costs are the owner's saved ones, so current prices are not their basis. */}
      {!vehicleLocked && tripTotalFuelCost > 0 && fuelPriceBasisLabel && (
        <div className="hero-card-row">
          <span>Fuel price basis</span>
          <strong>{fuelPriceBasisLabel}</strong>
        </div>
      )}
      <div className="hero-card-row">
        <span>Actual Stop Expenses</span>
        <strong>
          ${tripTotalActualCost.toFixed(2)}
        </strong>
      </div>
      <div className="hero-card-row">
        <span>Actual Gas</span>
        <strong>${tripTotalActualGasCost.toFixed(2)}</strong>
      </div>
      <div className="hero-card-row">
        <span>Actual Food</span>
        <strong>${tripTotalActualFoodCost.toFixed(2)}</strong>
      </div>
      <div className="hero-card-row">
        <span>Actual Misc</span>
        <strong>${tripTotalActualMiscCost.toFixed(2)}</strong>
      </div>
      <div className="hero-card-row">
        <span>Fuel Delta (Est vs Actual)</span>
        <strong>{formatDeltaCurrency(tripFuelDelta)}</strong>
      </div>
    </div>
  )
}
