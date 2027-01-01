import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Trip, TripStop } from '../../domain/trip/types'
import type { GasPriceLookupResult } from '../../domain/gas/types'
import { resolveTripVehicle } from '../../domain/vehicle/garage'
import { getTripStartState } from '../../domain/trip/stateCode'
import {
  buildStopPrices,
  planFuelPriceRequests,
  summariseBasis,
  type FuelPriceSeries,
} from '../../domain/gas/travelPrices'
import { useVehicleSettingsContext } from '../../hooks/useVehicleSettings'
import { useVehicleProfileSync } from '../../hooks/useVehicleProfileSync'
import { gasPriceService } from '../../services/gas/gasPriceService'
import { loadFuelPrices } from '../../services/gas/fuelPriceClient'
import { calculateStopCostsWithPrices } from '../../domain/trip/costCalculation'
import type { useTripsPersistence } from './useTripsPersistence'
import type { GetFuelPricesResponse } from '../../types/api'

// Compile-time check: the API contract response must satisfy the domain input type.
void (({} as GetFuelPricesResponse) satisfies FuelPriceSeries)

type Params = {
  currentTrip: Trip | null | undefined
  currentStops: TripStop[]
  setTripsState: ReturnType<typeof useTripsPersistence>['setTripsState']
  /** When false, recalculated fuel costs are never written into the trip. */
  persistDerived?: boolean
}

export function useTripFuelPricing({
  currentTrip,
  currentStops,
  setTripsState,
  persistDerived = true,
}: Params) {
  const { garage, debouncedGarage, profileSyncStatus } = useVehicleSettingsContext()
  useVehicleProfileSync()
  const [gasPriceByState, setGasPriceByState] = useState<
    Record<string, GasPriceLookupResult>
  >({})
  const gasPriceInFlight = useRef<Set<string>>(new Set())
  const fuelPriceInFlight = useRef<Set<string>>(new Set())
  const [fuelPriceResults, setFuelPriceResults] = useState<
    Record<string, Pick<FuelPriceSeries, 'points' | 'latest'>>
  >({})

  const currentTripVehicleId = currentTrip?.vehicleId
  const tripVehicle = useMemo(
    () => resolveTripVehicle(debouncedGarage, currentTripVehicleId),
    [debouncedGarage, currentTripVehicleId]
  )
  const fuelType = tripVehicle.fuelType
  const tripVehicleMpg = tripVehicle.mpg
  // The select resolves against the live garage so its value always matches an option.
  const selectedTripVehicleId = resolveTripVehicle(garage, currentTripVehicleId).id
  const setTripVehicle = useCallback((vehicleId: string) => {
    setTripsState((prev) => {
      const tripIndex = prev.trips.findIndex((t) => t.id === prev.currentTripId)
      if (tripIndex === -1) return prev
      const updatedTrips = [...prev.trips]
      updatedTrips[tripIndex] = {
        ...updatedTrips[tripIndex],
        vehicleId,
        updatedAt: new Date().toISOString(),
      }
      return { ...prev, trips: updatedTrips }
    })
  }, [setTripsState])

  // Extract start state for gas price lookup
  const startState = useMemo(() => {
    return getTripStartState(currentStops)
  }, [currentStops])

  // Fetch gas price for the trip's start state
  useEffect(() => {
    if (!startState || gasPriceInFlight.current.has(startState)) {
      return
    }

    gasPriceInFlight.current.add(startState)

    gasPriceService
      .getPriceForState(startState)
      .then((priceResult) => {
        setGasPriceByState((prev) => ({
          ...prev,
          [startState]: priceResult,
        }))
      })
      .catch((error) => {
        console.error(`Error fetching gas price for ${startState}:`, error)
        // Set a cached error result so we don't retry repeatedly
        setGasPriceByState((prev) => ({
          ...prev,
          [startState]: {
            state: startState,
            pricePerGallon: 0,
            source: 'Error',
            fetchedAt: new Date().toISOString(),
            error: 'Failed to fetch gas price',
          },
        }))
      })
      .finally(() => {
        gasPriceInFlight.current.delete(startState)
      })
  }, [startState])

  const fallbackGasPrice = startState ? gasPriceByState[startState]?.pricePerGallon : undefined

  const plannedFuelRequests = useMemo(
    () => planFuelPriceRequests(currentStops, startState, fuelType),
    [currentStops, startState, fuelType]
  )

  // Load EIA weekly prices for each planned request not already loaded
  useEffect(() => {
    for (const request of plannedFuelRequests) {
      const key = `${request.area}|${request.product}|${request.from}|${request.to}`
      if (fuelPriceInFlight.current.has(key)) continue
      fuelPriceInFlight.current.add(key)

      const store = (value: Pick<FuelPriceSeries, 'points' | 'latest'>) =>
        setFuelPriceResults((prev) => ({ ...prev, [key]: value }))

      loadFuelPrices(request.area, request.product, request.from, request.to)
        .then((result) => {
          if (result.kind === 'success') {
            store({ points: result.data.points, latest: result.data.latest })
          } else {
            store({ points: [], latest: null })
          }
        })
        .catch(() => store({ points: [], latest: null }))
    }
  }, [plannedFuelRequests])

  const fuelPriceResponses = useMemo(() => {
    const responses: FuelPriceSeries[] = []
    for (const request of plannedFuelRequests) {
      const loaded = fuelPriceResults[`${request.area}|${request.product}|${request.from}|${request.to}`]
      if (loaded) responses.push({ area: request.area, product: request.product, ...loaded })
    }
    return responses
  }, [plannedFuelRequests, fuelPriceResults])

  const stopPrices = useMemo(
    () => buildStopPrices(currentStops, startState, fuelType, fuelPriceResponses, fallbackGasPrice),
    [currentStops, startState, fuelType, fuelPriceResponses, fallbackGasPrice]
  )

  const fuelPricesLoaded = plannedFuelRequests.every(
    (r) => `${r.area}|${r.product}|${r.from}|${r.to}` in fuelPriceResults
  )

  // Costs from a partial set of inputs (fallback price before the weekly one, default
  // vehicle before the server garage) would be written and then written back: a save on load.
  const pricingSettled =
    profileSyncStatus !== 'loading' &&
    garage === debouncedGarage &&
    (!startState || startState in gasPriceByState) &&
    fuelPricesLoaded

  const fuelPriceBasis = useMemo(() => summariseBasis(stopPrices), [stopPrices])
  const fuelPriceBasisLabel = useMemo(() => {
    if (!fuelPriceBasis) return ''
    const hasFallback = [...stopPrices.values()].some((entry) => entry.basis === 'fallback')
    let label: string
    if (fuelPriceBasis === 'travel-week') label = 'Travel-week prices (EIA)'
    else if (fuelPriceBasis === 'latest') label = 'Latest weekly prices (EIA)'
    else if (fuelPriceBasis === 'fallback') {
      label = fuelType === 'diesel' ? "Today's national average (gasoline)" : "Today's national average"
    } else label = hasFallback ? 'Mixed: weekly and national prices' : 'Weekly prices (EIA)'
    return fuelType === 'diesel' ? `${label} · diesel` : label
  }, [fuelPriceBasis, stopPrices, fuelType])

  // True when a priced stop fell through to the built-in price (national lookup failed).
  // Waits for the weekly prices so the hint does not flash while they load.
  const usesDefaultFuelPrice =
    fuelPricesLoaded &&
    !!startState &&
    !!gasPriceByState[startState]?.source?.startsWith('Hardcoded Fallback') &&
    [...stopPrices.values()].some((entry) => entry.basis === 'fallback')

  // Recalculate fuel costs when stops, MPG, fuel type or prices change
  useEffect(() => {
    if (!persistDerived || !pricingSettled || !currentTrip) {
      return
    }

    // Calculate costs for all stops
    // With no price at all, only a blank distance invalidates its stored estimate.
    const updatedStops =
      stopPrices.size > 0
        ? calculateStopCostsWithPrices(currentTrip.stops, tripVehicleMpg, stopPrices)
        : currentTrip.stops.map((stop) =>
            stop.distanceFromPreviousMeters == null
              ? { ...stop, estimatedFuelCost: undefined }
              : stop
          )

    // Only update if costs actually changed (compared in cents)
    const toCents = (cost: number | undefined) =>
      cost == null ? null : Math.round(cost * 100)
    const costChanged = updatedStops.some((stop, idx) => {
      const original = currentTrip.stops[idx]
      return toCents(stop.estimatedFuelCost) !== toCents(original?.estimatedFuelCost)
    })

    if (!costChanged) {
      return
    }

    // Update trip with costs
    setTripsState((prev) => {
      const tripIndex = prev.trips.findIndex(
        (t) => t.id === prev.currentTripId
      )
      if (tripIndex === -1) return prev

      const updatedTrips = [...prev.trips]
      updatedTrips[tripIndex] = {
        ...updatedTrips[tripIndex],
        stops: updatedStops,
        updatedAt: new Date().toISOString(),
      }

      return {
        ...prev,
        trips: updatedTrips,
      }
    })
  }, [persistDerived, pricingSettled, stopPrices, currentTrip, tripVehicleMpg, setTripsState])

  return {
    garage,
    tripVehicle,
    selectedTripVehicleId,
    setTripVehicle,
    startState,
    gasPriceByState,
    fuelPriceBasisLabel,
    usesDefaultFuelPrice,
  }
}
