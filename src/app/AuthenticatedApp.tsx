import { useCallback, useEffect, useState } from 'react'
import { Planner } from './Planner'
import type { TripsState } from '../domain/trip/types'
import {
  loadTrips,
  importTrips,
  readLegacyLocalTrips,
  clearLegacyLocalTrips,
} from '../services/storage/tripStorage'
import {
  MAX_WAKE_RETRIES,
  DEFAULT_WAKE_DELAY_MS,
  MAX_WAKE_DELAY_MS,
} from '../features/trip/plannerTiming'
import { useAuth } from '../hooks/useAuth'

// Prevents two overlapping loads from importing the same browser-local trips twice.
let legacyImportRunning = false

type LoadPhase =
  | { kind: 'loading' }
  | { kind: 'waking' }
  | { kind: 'error'; message: string }
  | {
      kind: 'ready'
      state: TripsState
      versions: Record<string, number>
      savedSelection: string | null
      notice: string
    }

function AuthenticatedApp() {
  const { user, logout } = useAuth()
  const userId = user?.id ?? null
  const [phase, setPhase] = useState<LoadPhase>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)

  const handleSignOut = useCallback(async () => {
    let signedOut = false
    try {
      const result = await logout()
      signedOut = result.kind === 'success' || result.kind === 'auth-failure'
    } catch {
      signedOut = false
    }
    // Never hang on "Loading your trips...": fall back to an explicit error state.
    if (!signedOut) {
      setPhase({ kind: 'error', message: 'You have been signed out or your session expired. Please try again.' })
    }
  }, [logout])

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const run = async (wakeAttempt: number): Promise<void> => {
      const result = await loadTrips()
      if (cancelled) return

      if (result.kind === 'session-expired') {
        void handleSignOut()
        return
      }
      if (result.kind === 'database-waking') {
        setPhase({ kind: 'waking' })
        if (wakeAttempt < MAX_WAKE_RETRIES) {
          const delay = Math.min(
            (result.retryAfterSeconds ?? DEFAULT_WAKE_DELAY_MS / 1000) * 1000,
            MAX_WAKE_DELAY_MS,
          )
          timer = setTimeout(() => void run(wakeAttempt + 1), delay)
        } else {
          setPhase({ kind: 'error', message: 'The database is still waking up. Please try again.' })
        }
        return
      }
      if (result.kind === 'error') {
        setPhase({ kind: 'error', message: result.message })
        return
      }

      const versions: Record<string, number> = {}
      for (const entry of result.trips) versions[entry.trip.id] = entry.version
      const serverTrips = result.trips.map((entry) => entry.trip)
      const serverCurrent =
        result.currentTripId && serverTrips.some((trip) => trip.id === result.currentTripId)
          ? result.currentTripId
          : (serverTrips[0]?.id ?? null)
      let state: TripsState = { trips: serverTrips, currentTripId: serverCurrent }
      const savedSelection = serverCurrent
      let notice = ''

      // Import browser-local trips on every successful load until one import fully succeeds.
      // Any failure keeps the local keys (retry is safe: the server skips duplicate ids).
      const legacy = legacyImportRunning ? null : readLegacyLocalTrips()
      if (legacy && legacy.trips.length > 0) {
        legacyImportRunning = true
        let imported
        try {
          imported = await importTrips(legacy.trips)
        } finally {
          legacyImportRunning = false
        }
        if (imported.kind === 'imported') {
          clearLegacyLocalTrips()
          if (cancelled) return
          const importedIds = new Set(imported.imported)
          const added = legacy.trips.filter((trip) => importedIds.has(trip.id))
          for (const trip of added) versions[trip.id] = 1
          const known = new Set(serverTrips.map((trip) => trip.id))
          const fresh = added.filter((trip) => !known.has(trip.id))
          const preferred =
            legacy.currentTripId && fresh.some((trip) => trip.id === legacy.currentTripId)
              ? legacy.currentTripId
              : (fresh[0]?.id ?? null)
          state = {
            trips: [...serverTrips, ...fresh],
            currentTripId: serverCurrent ?? preferred,
          }
          const count = added.length
          notice = `Imported ${count} trip${count === 1 ? '' : 's'} from this browser into your account.`
          if (imported.skipped.length > 0) {
            notice += ` ${imported.skipped.length} ${imported.skipped.length === 1 ? 'was' : 'were'} already in your account.`
          }
        } else {
          if (cancelled) return
          if (imported.kind === 'session-expired') {
            void handleSignOut()
            return
          }
          notice = 'Your local trips could not be imported yet; they are still on this device.'
        }
      }
      setPhase({ kind: 'ready', state, versions, savedSelection, notice })
    }

    void run(0).catch((error: unknown) => {
      if (!cancelled) {
        setPhase({
          kind: 'error',
          message: error instanceof Error ? error.message : 'Unable to load trips.',
        })
      }
    })

    return () => {
      cancelled = true
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [userId, attempt, handleSignOut])

  if (phase.kind === 'loading') {
    return (
      <div className="app-shell">
        <p role="status">Loading your trips...</p>
      </div>
    )
  }
  if (phase.kind === 'waking') {
    return (
      <div className="app-shell">
        <p role="status">The database is waking up. This can take a few seconds...</p>
      </div>
    )
  }
  if (phase.kind === 'error') {
    return (
      <div className="app-shell">
        <p role="alert">{phase.message}</p>
        <button
          className="ghost"
          type="button"
          onClick={() => {
            setPhase({ kind: 'loading' })
            setAttempt((n) => n + 1)
          }}
        >
          Try again
        </button>
      </div>
    )
  }

  return (
    <Planner
      initialState={phase.state}
      initialVersions={phase.versions}
      savedSelection={phase.savedSelection}
      notice={phase.notice}
      isAdmin={user?.isAdmin === true}
      onSessionExpired={handleSignOut}
      onSignOut={handleSignOut}
      userEmail={user?.email ?? null}
    />
  )
}

export default AuthenticatedApp
