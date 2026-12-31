import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { OPENROUTE_API_KEY } from '../../config/env'
import type { Trip, TripStop, TripsState } from '../../domain/trip/types'
import { useRoutesEnabled } from '../../hooks/useRoutesEnabled'
import { geocodeAddress } from '../../services/geocoding/geocodingService'
import { createOpenSourceRoutingProvider } from '../../services/maps/openSourceRouting'
import { setRoutingProvider } from '../../services/maps/routesService'
import { calculateTripDistances } from '../../services/maps/tripDistances'

const geocodeKey = (stop: TripStop) => `${stop.id}\u0000${stop.address}`

type StopEditingOptions = {
  currentTrip: Trip | null | undefined
  currentStops: TripStop[]
  setTripsState: Dispatch<SetStateAction<TripsState>>
  clearStop: (stopId: string) => void
  /** When false, stops are never geocoded or measured automatically. */
  backfill?: boolean
}

export function useStopEditing({
  currentTrip,
  currentStops,
  setTripsState,
  clearStop,
  backfill = true,
}: StopEditingOptions) {
  const geocodingInFlight = useRef(false)
  const mountedRef = useRef(true)
  const latestStopsRef = useRef(currentStops)
  // id+address of every stop already geocoded (or attempted) while mounted; a stop is
  // geocoded again only when its address changes.
  const geocodeAttemptedRef = useRef(new Set<string>())
  const [geocodePass, setGeocodePass] = useState(0)
  const distanceCalculationInFlight = useRef(false)
  const previousLocationsRef = useRef<string>('')
  const [routesEnabled] = useRoutesEnabled()

  useEffect(() => {
    const provider = createOpenSourceRoutingProvider({
      openRouteServiceApiKey: OPENROUTE_API_KEY || undefined,
    })
    setRoutingProvider(provider)
  }, [])

  const addStop = useCallback(
    (stop: TripStop) => {
      if (!currentTrip) return

      setTripsState((prev) => {
        const tripIndex = prev.trips.findIndex((t) => t.id === prev.currentTripId)
        if (tripIndex === -1) return prev

        const updatedTrips = [...prev.trips]
        const trip = updatedTrips[tripIndex]

        // Keep starting points at the beginning, sort others chronologically
        const startingPoints = trip.stops.filter((s) => s.label === 'Starting point')
        const otherStops = trip.stops.filter((s) => s.label !== 'Starting point')
        
        // Add new stop and sort by date
        const allOtherStops = stop.label === 'Starting point' ? otherStops : [...otherStops, stop]
        
        // Sort stops chronologically by startDate
        // Stops without dates go to the end
        allOtherStops.sort((a, b) => {
          if (!a.startDate && !b.startDate) return 0
          if (!a.startDate) return 1
          if (!b.startDate) return -1
          return a.startDate.localeCompare(b.startDate)
        })
        
        const newStops =
          stop.label === 'Starting point'
            ? [stop, ...allOtherStops]
            : [...startingPoints, ...allOtherStops]

        updatedTrips[tripIndex] = {
          ...trip,
          stops: newStops,
          updatedAt: new Date().toISOString(),
        }

        return {
          ...prev,
          trips: updatedTrips,
        }
      })
    },
    [currentTrip, setTripsState]
  )

  const removeStop = useCallback((stopId: string) => {
    setTripsState((prev) => {
      const tripIndex = prev.trips.findIndex((t) => t.id === prev.currentTripId)
      if (tripIndex === -1) return prev

      const updatedTrips = [...prev.trips]
      updatedTrips[tripIndex] = {
        ...updatedTrips[tripIndex],
        stops: updatedTrips[tripIndex].stops.filter((s) => s.id !== stopId),
        updatedAt: new Date().toISOString(),
      }

      return {
        ...prev,
        trips: updatedTrips,
      }
    })

    clearStop(stopId)
  }, [clearStop, setTripsState])

  const updateStop = useCallback(
    (stopId: string, updates: Partial<TripStop>) => {
      setTripsState((prev) => {
        const tripIndex = prev.trips.findIndex((t) => t.id === prev.currentTripId)
        if (tripIndex === -1) return prev

        const updatedTrips = [...prev.trips]
        updatedTrips[tripIndex] = {
          ...updatedTrips[tripIndex],
          stops: updatedTrips[tripIndex].stops.map((stop) =>
            stop.id === stopId ? { ...stop, ...updates } : stop
          ),
          updatedAt: new Date().toISOString(),
        }

        return {
          ...prev,
          trips: updatedTrips,
        }
      })
    },
    [setTripsState]
  )

  const reorderStops = useCallback(
    (stopId: string, direction: 'up' | 'down') => {
      if (!currentTrip) return

      setTripsState((prev) => {
        const tripIndex = prev.trips.findIndex((t) => t.id === prev.currentTripId)
        if (tripIndex === -1) return prev

        const trip = prev.trips[tripIndex]
        const stops = [...trip.stops]
        const currentIndex = stops.findIndex((s) => s.id === stopId)
        
        if (currentIndex === -1) return prev

        // Calculate target index based on direction
        const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1
        
        // Validate target index is within bounds
        if (targetIndex < 0 || targetIndex >= stops.length) return prev

        // Don't allow reordering if it would separate starting points from the beginning
        const isStartingPoint = stops[currentIndex].label === 'Starting point'
        const targetIsStartingPoint = stops[targetIndex].label === 'Starting point'
        
        // Starting points must stay at the beginning
        if (isStartingPoint && direction === 'down' && !targetIsStartingPoint) {
          return prev
        }
        if (!isStartingPoint && direction === 'up' && targetIsStartingPoint) {
          return prev
        }

        // Swap the stops
        const temp = stops[currentIndex]
        stops[currentIndex] = stops[targetIndex]
        stops[targetIndex] = temp

        const updatedTrips = [...prev.trips]
        updatedTrips[tripIndex] = {
          ...trip,
          stops,
          updatedAt: new Date().toISOString(),
        }

        return {
          ...prev,
          trips: updatedTrips,
        }
      })
    },
    [currentTrip, setTripsState]
  )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    latestStopsRef.current = currentStops
  }, [currentStops])

  useEffect(() => {
    if (!backfill || geocodingInFlight.current) {
      return
    }

    // Find stops that need geocoding, prioritizing manual entries
    // Include stops that don't have location yet, excluding those in error state
    const pendingStops = currentStops.filter(
      (stop) =>
        !stop.location && stop.status !== 'error' && !geocodeAttemptedRef.current.has(geocodeKey(stop)),
    )

    // Sort to prioritize manual entries first (they should be geocoded ASAP)
    const sortedPendingStops = pendingStops.sort((a, b) => {
      const aIsManual = a.manualEntry ? 1 : 0
      const bIsManual = b.manualEntry ? 1 : 0
      return bIsManual - aIsManual // manualEntry: true comes first
    })

    if (sortedPendingStops.length === 0) {
      return
    }

    geocodingInFlight.current = true
    // Marking a stop 'geocoding' changes currentStops and re-runs this effect, so the run
    // must not be cancelled by that re-run (it used to be, which dropped every result);
    // only unmount stops it.
    // The stop may have been removed, or its address edited, while it was being geocoded.
    const isStillCurrent = (s: TripStop) =>
      latestStopsRef.current.some((c) => c.id === s.id && c.address === s.address)

    const run = async () => {
      for (const stop of sortedPendingStops) {
        if (!mountedRef.current) return
        if (!isStillCurrent(stop)) continue
        geocodeAttemptedRef.current.add(geocodeKey(stop))
        updateStop(stop.id, { status: 'geocoding' })
        try {
          const result = await geocodeAddress(stop.address)
          if (!mountedRef.current) {
            return
          }
          if (!isStillCurrent(stop)) {
            continue
          }

          if (!result?.location) {
            // For manual entries, don't show error status
            // They're allowed to have no coordinates
            updateStop(stop.id, { 
              status: stop.manualEntry ? 'idle' : 'error' 
            })
            continue
          }

          updateStop(stop.id, {
            location: result.location,
            status: 'ready',
          })
        } catch (error) {
          console.error('Geocoding error:', error)
          if (mountedRef.current && isStillCurrent(stop)) {
            // For manual entries, don't show error status
            updateStop(stop.id, {
              status: stop.manualEntry ? 'idle' : 'error'
            })
          }
        }
      }
    }

    run()
      .catch(() => undefined)
      .finally(() => {
        geocodingInFlight.current = false
        if (!mountedRef.current) return
        // Re-runs triggered while this run was in flight returned early; run once more if
        // a stop was added or re-addressed meanwhile. Stops already attempted are not
        // retried, so manual entries left without coordinates do not loop.
        const missed = latestStopsRef.current.some(
          (s) => !s.location && s.status !== 'error' && !geocodeAttemptedRef.current.has(geocodeKey(s)),
        )
        if (missed) setGeocodePass((n) => n + 1)
      })
  }, [backfill, currentStops, updateStop, geocodePass])

  // Calculate distances for all consecutive stop pairs
  useEffect(() => {
    if (!backfill || !currentTrip || currentStops.length < 2 || !routesEnabled) {
      return
    }

    // Prevent concurrent distance calculations for the same trip
    if (distanceCalculationInFlight.current) {
      return
    }

    // Check if locations have actually changed
    const currentLocationsHash = currentStops
      .map((stop) =>
        stop.location ? `${stop.location.lat},${stop.location.lng}` : 'none'
      )
      .join('|')
    
    if (currentLocationsHash === previousLocationsRef.current) {
      return
    }

    const stopsNeedingDistance = currentStops.some(
      (stop) => stop.location && !stop.distanceFromPreviousMeters
    )

    if (!stopsNeedingDistance) {
      previousLocationsRef.current = currentLocationsHash
      return
    }

    previousLocationsRef.current = currentLocationsHash
    distanceCalculationInFlight.current = true

    const calculateDistancesAsync = async () => {
      try {
        const updatedStops = await calculateTripDistances(currentStops)
        
        // Update trip with new distance data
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
      } catch (error) {
        console.error('Error calculating distances:', error)
      } finally {
        distanceCalculationInFlight.current = false
      }
    }

    void calculateDistancesAsync()
  }, [backfill, currentTrip, currentStops, routesEnabled, setTripsState])

  return { addStop, removeStop, updateStop, reorderStops }
}
