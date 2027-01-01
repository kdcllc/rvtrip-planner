import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { TripsState } from '../../domain/trip/types'
import { createAdminTripsApi, type TripsApi } from '../../services/storage/tripStorage'

type TripOwner = { id: string; email: string }

type PlannerArgs = {
  initialState: TripsState
  initialVersions: Record<string, number>
  tripsApi: TripsApi
  adminEdit: {
    owner: TripOwner
    onExit: () => void
    onTripDeleted: () => void
    onTripUnreadable: (unreadable: boolean) => void
  }
}

interface AdminTripEditorProps {
  owner: TripOwner
  tripId: string
  onExit: (notice?: string) => void
  onSessionExpired: () => void
  renderPlanner: (args: PlannerArgs) => ReactNode
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; initialState: TripsState; initialVersions: Record<string, number> }

/** Loads another user's trips and hands them to the planner. Remount per owner and trip. */
export function AdminTripEditor({
  owner,
  tripId,
  onExit,
  onSessionExpired,
  renderPlanner,
}: AdminTripEditorProps) {
  const [tripsApi] = useState(() => createAdminTripsApi(owner.id))
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [unreadable, setUnreadable] = useState(false)
  const expiredRef = useRef(onSessionExpired)
  useEffect(() => {
    expiredRef.current = onSessionExpired
  })

  useEffect(() => {
    let active = true
    const fail = (message: string) => setLoad({ kind: 'error', message })
    void tripsApi.loadTrips().then((result) => {
      if (!active) return
      if (result.kind === 'session-expired') expiredRef.current()
      else if (result.kind === 'database-waking') {
        fail('The database is waking up. Try again in a moment.')
      } else if (result.kind === 'error') fail(result.message)
      else if (!result.trips.some((entry) => entry.trip.id === tripId)) {
        fail('This trip is no longer available.')
      } else {
        setLoad({
          kind: 'ready',
          initialState: { trips: result.trips.map((entry) => entry.trip), currentTripId: tripId },
          initialVersions: Object.fromEntries(
            result.trips.map((entry) => [entry.trip.id, entry.version])
          ),
        })
      }
    })
    return () => {
      active = false
    }
  }, [tripsApi, tripId, attempt])

  if (load.kind === 'ready') {
    return (
      <>
        {unreadable ? (
          <p role="alert" className="admin-error">
            The stored copy of this trip can't be read, so changes to it can't be saved. Your edits
            stay on screen until you exit.
          </p>
        ) : null}
        {renderPlanner({
          initialState: load.initialState,
          initialVersions: load.initialVersions,
          tripsApi,
          adminEdit: {
            owner,
            onExit: () => onExit(),
            onTripDeleted: () =>
              onExit(`${owner.email} deleted the trip you were editing. Returned to the trips list.`),
            onTripUnreadable: setUnreadable,
          },
        })}
      </>
    )
  }

  return (
    <div className="admin-view">
      {load.kind === 'loading' ? (
        <p role="status">Loading {owner.email}'s trip…</p>
      ) : (
        <>
          <p role="alert" className="admin-error">
            {load.message}
          </p>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setLoad({ kind: 'loading' })
              setAttempt((n) => n + 1)
            }}
          >
            Retry
          </button>
        </>
      )}
      {/* Nothing is loaded yet, so there is nothing to flush. */}
      <button type="button" className="ghost" onClick={() => onExit()}>
        Back to trips
      </button>
    </div>
  )
}
