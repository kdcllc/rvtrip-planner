import { useCallback, useEffect, useRef, useState } from 'react'
import type { Trip, TripsState } from '../../domain/trip/types'
import type { VersionedTrip } from '../../types/api'
import {
  loadTrips,
  saveTrip,
  deleteTrip,
  saveTripSelection,
  importTrips,
} from '../../services/storage/tripStorage'
import { mergeServerTrips } from '../../domain/trip/syncMerge'
import {
  SAVE_DEBOUNCE_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  AUTO_SYNC_MIN_INTERVAL_MS,
  MAX_WAKE_RETRIES,
  DEFAULT_WAKE_DELAY_MS,
  MAX_WAKE_DELAY_MS,
} from './plannerTiming'

type SaveBanner =
  | { kind: 'none' }
  | { kind: 'waking' }
  | { kind: 'retrying' }
  | { kind: 'error'; message: string }

type FlushOutcome = 'session-expired' | undefined

type UseTripsPersistenceOptions = {
  initialState: TripsState
  /** Server version per trip id (every trip in initialState is already persisted). */
  initialVersions: Record<string, number>
  /** The current-trip id the server already knows about. */
  savedSelection: string | null
  onSessionExpired: () => void | Promise<void>
  onSignOut: () => void | Promise<void>
}

type ImportOutcome =
  | { ok: true; added: Trip[]; skippedCount: number }
  | { ok: false; error: string }

/**
 * Owns the trips state and everything that saves and syncs it with the server.
 */
export function useTripsPersistence({
  initialState,
  initialVersions,
  savedSelection,
  onSessionExpired,
  onSignOut,
}: UseTripsPersistenceOptions) {
  const [tripsState, setTripsState] = useState<TripsState>(initialState)
  const [saveBanner, setSaveBanner] = useState<SaveBanner>({ kind: 'none' })
  const [conflicts, setConflicts] = useState<Record<string, VersionedTrip | null>>({})
  const [hasUnsaved, setHasUnsaved] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncMessage, setSyncMessage] = useState('')

  // Per-trip auto-save. A trip is "dirty" while its object differs from the last object the
  // server confirmed; dirty trips, pending deletes and selection changes are flushed after a
  // debounce and RETRIED until they succeed (database waking, network blips). Never silent.
  const versionsRef = useRef<Record<string, number>>({ ...initialVersions })
  const savedTripsRef = useRef<Map<string, Trip>>(
    new Map(initialState.trips.map((trip) => [trip.id, trip])),
  )
  const pendingDeletesRef = useRef<Set<string>>(new Set())
  const savedSelectionRef = useRef<string | null>(savedSelection)
  const conflictsRef = useRef<Record<string, VersionedTrip | null>>({})
  const latestStateRef = useRef<TripsState>(initialState)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryAttemptRef = useRef(0)
  const inFlightRef = useRef<Promise<FlushOutcome> | null>(null)
  const flushRef = useRef<() => Promise<FlushOutcome>>(async () => undefined)
  const unmountedRef = useRef(false)
  const onSessionExpiredRef = useRef(onSessionExpired)
  useEffect(() => {
    onSessionExpiredRef.current = onSessionExpired
  }, [onSessionExpired])

  const hasDirtyTrips = useCallback(
    () =>
      pendingDeletesRef.current.size > 0 ||
      latestStateRef.current.trips.some((trip) => savedTripsRef.current.get(trip.id) !== trip),
    [],
  )
  const needsSave = useCallback(
    () => hasDirtyTrips() || latestStateRef.current.currentTripId !== savedSelectionRef.current,
    [hasDirtyTrips],
  )

  const runFlush = useCallback(async (): Promise<FlushOutcome> => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
    let retry = false
    let waking = false
    let retryAfterMs: number | undefined
    let hardError = ''
    const failRetry = (result: { kind: string; retryAfterSeconds?: number }) => {
      retry = true
      if (result.kind === 'database-waking') {
        waking = true
        if (result.retryAfterSeconds !== undefined) retryAfterMs = result.retryAfterSeconds * 1000
      }
    }
    const expired = (): FlushOutcome => {
      if (!unmountedRef.current) void onSessionExpiredRef.current()
      return 'session-expired'
    }

    for (const id of [...pendingDeletesRef.current]) {
      const result = await deleteTrip(id)
      if (result.kind === 'saved') {
        pendingDeletesRef.current.delete(id)
        delete versionsRef.current[id]
        savedTripsRef.current.delete(id)
      } else if (result.kind === 'session-expired') {
        return expired()
      } else {
        failRetry(result)
        break
      }
    }

    if (!retry) {
      const dirtyTrips = latestStateRef.current.trips.filter(
        (trip) => savedTripsRef.current.get(trip.id) !== trip && !(trip.id in conflictsRef.current),
      )
      for (const trip of dirtyTrips) {
        const result = await saveTrip(trip, versionsRef.current[trip.id] ?? null)
        if (result.kind === 'saved') {
          versionsRef.current[trip.id] = result.version
          savedTripsRef.current.set(trip.id, trip)
        } else if (result.kind === 'conflict') {
          conflictsRef.current = { ...conflictsRef.current, [trip.id]: result.current }
          if (!unmountedRef.current) setConflicts(conflictsRef.current)
        } else if (result.kind === 'session-expired') {
          return expired()
        } else if (result.kind === 'database-waking' || result.retryable) {
          failRetry(result)
          break
        } else {
          hardError = result.message
        }
      }
    }

    if (!retry) {
      const selection = latestStateRef.current.currentTripId
      if (selection !== savedSelectionRef.current) {
        const result = await saveTripSelection(selection)
        if (result.kind === 'session-expired') return expired()
        if (result.kind === 'database-waking') {
          failRetry(result)
        } else {
          // Best-effort: a non-retryable selection failure is not worth looping on.
          savedSelectionRef.current = selection
        }
      }
    }

    if (unmountedRef.current) return undefined
    setHasUnsaved(hasDirtyTrips())
    if (retry) {
      const attempt = retryAttemptRef.current
      retryAttemptRef.current += 1
      const delay = Math.min(retryAfterMs ?? RETRY_BASE_MS * 2 ** attempt, RETRY_MAX_MS)
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null
        void flushRef.current()
      }, delay)
      setSaveBanner({ kind: waking ? 'waking' : 'retrying' })
    } else {
      retryAttemptRef.current = 0
      setSaveBanner(hardError ? { kind: 'error', message: hardError } : { kind: 'none' })
    }
    return undefined
  }, [hasDirtyTrips])

  // Serialises flushes: a caller arriving mid-flush waits, then runs its own pass.
  const flush = useCallback(async (): Promise<FlushOutcome> => {
    while (inFlightRef.current) await inFlightRef.current
    const run = runFlush().catch((): FlushOutcome => {
      if (!unmountedRef.current) {
        setSaveBanner({ kind: 'error', message: 'Could not save your trips.' })
      }
      return undefined
    })
    inFlightRef.current = run
    try {
      return await run
    } finally {
      if (inFlightRef.current === run) inFlightRef.current = null
    }
  }, [runFlush])

  useEffect(() => {
    flushRef.current = flush
  }, [flush])

  // Sign out: flush any unsaved work BEFORE logging out (the cookie dies with logout).
  const handleSignOutClick = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
    if (needsSave()) {
      const outcome = await flush()
      if (outcome === 'session-expired') return
    }
    await onSignOut()
  }, [flush, needsSave, onSignOut])

  useEffect(() => {
    latestStateRef.current = tripsState
    setHasUnsaved(hasDirtyTrips())
    if (!needsSave()) return
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null
      void flush()
    }, SAVE_DEBOUNCE_MS)
  }, [tripsState, flush, hasDirtyTrips, needsSave])

  useEffect(() => {
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
        void flushRef.current()
      }
    }
  }, [])

  // Warn before leaving the page while edits or deletes are not yet confirmed saved.
  useEffect(() => {
    if (!hasUnsaved) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasUnsaved])

  const clearConflict = useCallback((tripId: string) => {
    const { [tripId]: _removed, ...rest } = conflictsRef.current
    void _removed
    conflictsRef.current = rest
    setConflicts(rest)
  }, [])

  const handleKeepMine = useCallback(
    (tripId: string) => {
      const current = conflictsRef.current[tripId] ?? null
      if (current) versionsRef.current[tripId] = current.version
      else delete versionsRef.current[tripId]
      clearConflict(tripId)
      void flush()
    },
    [clearConflict, flush],
  )

  const handleLoadSaved = useCallback(
    (tripId: string) => {
      const current = conflictsRef.current[tripId] ?? null
      clearConflict(tripId)
      if (current) {
        versionsRef.current[tripId] = current.version
        savedTripsRef.current.set(tripId, current.trip)
        setTripsState((prev) =>
          prev.trips.some((trip) => trip.id === tripId)
            ? { ...prev, trips: prev.trips.map((trip) => (trip.id === tripId ? current.trip : trip)) }
            : { ...prev, trips: [...prev.trips, current.trip] },
        )
      } else {
        delete versionsRef.current[tripId]
        savedTripsRef.current.delete(tripId)
        setTripsState((prev) => {
          const trips = prev.trips.filter((trip) => trip.id !== tripId)
          const currentTripId =
            prev.currentTripId === tripId ? (trips[0]?.id ?? null) : prev.currentTripId
          return { trips, currentTripId }
        })
      }
    },
    [clearConflict],
  )

  const syncRunningRef = useRef(false)
  const lastSyncAtRef = useRef(0)

  const syncTrips = useCallback(
    async (mode: 'manual' | 'auto'): Promise<void> => {
      if (syncRunningRef.current) return
      syncRunningRef.current = true
      if (!unmountedRef.current) {
        setIsSyncing(true)
        if (mode === 'manual') setSyncMessage('')
      }
      const report = (message: string) => {
        if (!unmountedRef.current) setSyncMessage(message)
      }
      try {
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current)
          saveTimerRef.current = null
        }
        const outcome = await flush()
        if (outcome === 'session-expired') return
        if (mode === 'auto' && needsSave()) return

        const snapshot = latestStateRef.current
        let result = await loadTrips()
        for (let wake = 0; result.kind === 'database-waking' && wake < MAX_WAKE_RETRIES; wake += 1) {
          const delay = Math.min(
            (result.retryAfterSeconds ?? DEFAULT_WAKE_DELAY_MS / 1000) * 1000,
            MAX_WAKE_DELAY_MS,
          )
          await new Promise<void>((resolve) => setTimeout(resolve, delay))
          if (unmountedRef.current) return
          result = await loadTrips()
        }
        if (unmountedRef.current) return

        if (result.kind === 'session-expired') {
          void onSessionExpiredRef.current()
          return
        }
        if (result.kind === 'database-waking') {
          if (mode === 'manual') report('The database is still waking up. Please try again.')
          return
        }
        if (result.kind === 'error') {
          if (mode === 'manual') report(result.message)
          return
        }

        if (latestStateRef.current !== snapshot) {
          if (mode === 'manual') report('Your trips changed while syncing — press Sync again.')
          return
        }
        const merged = mergeServerTrips({
          local: latestStateRef.current,
          savedTrips: savedTripsRef.current,
          versions: versionsRef.current,
          pendingDeletes: pendingDeletesRef.current,
          server: { trips: result.trips, currentTripId: result.currentTripId },
        })
        versionsRef.current = merged.versions
        savedTripsRef.current = merged.savedTrips
        savedSelectionRef.current =
          merged.state.currentTripId !== null &&
          result.currentTripId === merged.state.currentTripId
            ? merged.state.currentTripId
            : result.currentTripId
        conflictsRef.current = {}
        setConflicts({})
        setTripsState(merged.state)

        if (merged.overwritten.length > 0) {
          report(
            `Server copy kept for: ${merged.overwritten.join(', ')}. Edits to these trips on this device were not saved.`,
          )
        } else if (mode === 'manual') {
          report(
            `Synced at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          )
        }
      } finally {
        syncRunningRef.current = false
        lastSyncAtRef.current = Date.now()
        if (!unmountedRef.current) setIsSyncing(false)
      }
    },
    [flush, needsSave],
  )

  // Auto-sync when the tab regains focus. Never on mount, never from timers, and only when
  // nothing is unsaved, no flush/conflict/sync is active, and 30 s have passed.
  useEffect(() => {
    lastSyncAtRef.current = Date.now()
    const maybeAutoSync = () => {
      if (syncRunningRef.current || inFlightRef.current !== null) return
      if (needsSave() || Object.keys(conflictsRef.current).length > 0) return
      if (Date.now() - lastSyncAtRef.current < AUTO_SYNC_MIN_INTERVAL_MS) return
      void syncTrips('auto')
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') maybeAutoSync()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('focus', maybeAutoSync)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('focus', maybeAutoSync)
    }
  }, [needsSave, syncTrips])

  const notifySessionExpired = useCallback(() => {
    void onSessionExpiredRef.current()
  }, [])

  // Bookkeeping for a trip the user is deleting; the caller removes it from state.
  const recordTripDelete = useCallback(
    (tripId: string) => {
      // Only trips the server knows about need a DELETE; the flush retries it until it succeeds.
      if (tripId in versionsRef.current) {
        pendingDeletesRef.current.add(tripId)
      }
      if (tripId in conflictsRef.current) clearConflict(tripId)
    },
    [clearConflict],
  )

  // Import trips into the account (database); the caller merges `added` into local state.
  const importIntoAccount = useCallback(async (trips: Trip[]): Promise<ImportOutcome> => {
    const result = await importTrips(trips)
    if (result.kind === 'session-expired') {
      void onSessionExpiredRef.current()
      return { ok: false, error: 'Your session expired. Please sign in again.' }
    }
    if (result.kind === 'database-waking') {
      return { ok: false, error: 'The database is waking up. Please try again in a few seconds.' }
    }
    if (result.kind === 'error') {
      return { ok: false, error: result.message }
    }
    const importedIds = new Set(result.imported)
    const added = trips.filter((trip) => importedIds.has(trip.id))
    for (const trip of added) {
      versionsRef.current[trip.id] = 1
      savedTripsRef.current.set(trip.id, trip)
    }
    return { ok: true, added, skippedCount: result.skipped.length }
  }, [])

  return {
    tripsState,
    setTripsState,
    saveBanner,
    conflicts,
    hasUnsaved,
    isSyncing,
    syncMessage,
    flush,
    syncTrips,
    handleSignOutClick,
    handleKeepMine,
    handleLoadSaved,
    recordTripDelete,
    importIntoAccount,
    notifySessionExpired,
  }
}
