import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { OPENROUTE_API_KEY } from '../../config/env'
import type { Trip, TripStop, TripsState } from '../../domain/trip/types'
import { useRoutesEnabled } from '../../hooks/useRoutesEnabled'
import { geocodeAddress } from '../../services/geocoding/geocodingService'
import { createOpenSourceRoutingProvider } from '../../services/maps/openSourceRouting'
import { setRoutingProvider } from '../../services/maps/routesService'
import { calculateTripDistances } from '../../services/maps/tripDistances'

const geocodeKey = (stop: TripStop) => `${stop.id}\u0000${stop.address}`

const pointKey = (stop: TripStop) =>
  stop.location ? `${stop.location.lat},${stop.location.lng}` : 'none'

/** A first geocode of an unchanged address is not a move. */
const hasMoved = (before: TripStop, after: TripStop) =>
  before.location ? pointKey(before) !== pointKey(after) : before.address !== after.address

/** For each stop, the point of the nearest located stop before it. */
const previousPoints = (stops: TripStop[]) => {
  let previous = 'none'
  return new Map(
    stops.map((s) => {
      const entry = [s.id, previous] as const
      if (s.location) previous = pointKey(s)
      return entry
    }),
  )
}

/** Blanks the measurements of the leg ending at a stop. */
const clearLegMetrics = (stop: TripStop): TripStop => ({
  ...stop,
  distanceFromPreviousMeters: undefined,
  durationFromPreviousSeconds: undefined,
})

/** Blanks the leg measurements of every stop whose previous located stop changed. */
const clearChangedLegs = (before: TripStop[], after: TripStop[]) => {
  const old = previousPoints(before)
  const current = previousPoints(after)
  return after.map((s) =>
    (s.distanceFromPreviousMeters != null || s.durationFromPreviousSeconds != null) &&
    old.has(s.id) &&
    old.get(s.id) !== current.get(s.id)
      ? clearLegMetrics(s)
      : s,
  )
}

/** Applies an edit; a moved stop loses the measurements of the legs on both sides of it. */
const applyStopUpdate = (stops: TripStop[], stopId: string, updates: Partial<TripStop>) => {
  const index = stops.findIndex((s) => s.id === stopId)
  if (index === -1) return stops
  const next = [...stops]
  next[index] = { ...stops[index], ...updates }
  // A newly added stop getting its first location splits the following leg.
  const joinsRoute =
    !stops[index].location &&
    !!next[index].location &&
    next[index].distanceFromPreviousMeters == null
  if (!hasMoved(stops[index], next[index])) {
    return joinsRoute ? clearChangedLegs(stops, next) : next
  }
  next[index] = clearLegMetrics(next[index])
  const following = next.findIndex((s, i) => i > index && s.location)
  if (following !== -1) {
    next[following] = clearLegMetrics(next[following])
  }
  return next
}

/** Both ends of the leg ending at each located stop. */
const legKeys = (stops: TripStop[]) => {
  const located = stops.filter((s) => s.location)
  return new Map(
    located.slice(1).map((s, i) => [s.id, `${pointKey(located[i])}>${pointKey(s)}`]),
  )
}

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
  const [distancePass, setDistancePass] = useState(0)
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
          stops: clearChangedLegs(trip.stops, newStops),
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
        stops: clearChangedLegs(
          updatedTrips[tripIndex].stops,
          updatedTrips[tripIndex].stops.filter((s) => s.id !== stopId),
        ),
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
          stops: applyStopUpdate(updatedTrips[tripIndex].stops, stopId, updates),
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
          stops: clearChangedLegs(trip.stops, stops),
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
    const currentLocationsHash = currentStops.map(pointKey).join('|')
    
    if (currentLocationsHash === previousLocationsRef.current) {
      return
    }

    // The first located stop has no leg, so it never needs a distance.
    const stopsNeedingDistance = currentStops
      .filter((stop) => stop.location)
      .slice(1)
      .some((stop) => stop.distanceFromPreviousMeters == null)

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

          // Stops may have changed while measuring: take only measurements whose leg is unchanged.
          const measuredLegs = legKeys(currentStops)
          const currentLegs = legKeys(prev.trips[tripIndex].stops)
          const measured = new Map(updatedStops.map((s) => [s.id, s]))
          let changed = false
          const stops = prev.trips[tripIndex].stops.map((stop) => {
            const { distanceFromPreviousMeters: distance, durationFromPreviousSeconds: duration } =
              measured.get(stop.id) ?? {}
            const leg = currentLegs.get(stop.id)
            if (
              distance == null ||
              (distance === stop.distanceFromPreviousMeters &&
                duration === stop.durationFromPreviousSeconds) ||
              !leg ||
              leg !== measuredLegs.get(stop.id)
            ) {
              return stop
            }
            changed = true
            return {
              ...stop,
              distanceFromPreviousMeters: distance,
              durationFromPreviousSeconds: duration,
            }
          })
          if (!changed) return prev

          const updatedTrips = [...prev.trips]
          updatedTrips[tripIndex] = {
            ...updatedTrips[tripIndex],
            stops,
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
        // Re-runs while measuring returned early; measure again if a stop moved meanwhile.
        const latestHash = latestStopsRef.current.map(pointKey).join('|')
        if (mountedRef.current && latestHash !== previousLocationsRef.current) {
          setDistancePass((n) => n + 1)
        }
      }
    }

    void calculateDistancesAsync()
  }, [backfill, currentTrip, currentStops, routesEnabled, setTripsState, distancePass])

  return { addStop, removeStop, updateStop, reorderStops }
}
