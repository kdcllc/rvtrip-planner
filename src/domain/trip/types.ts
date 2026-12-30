import type { Trip } from '@contract/trip'

export type {
  ReservationStatus,
  Trip,
  TripStop,
  TripStopSource,
  TripStopSourceName,
  TripStopStatus,
} from '@contract/trip'

export type TripsState = {
  trips: Trip[]
  currentTripId: string | null
}
