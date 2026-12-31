import type { Trip } from '@contract/trip'

export type {
  Trip,
  TripStop,
  TripStopSourceName,
  TripStopStatus,
} from '@contract/trip'

export type TripsState = {
  trips: Trip[]
  currentTripId: string | null
}
