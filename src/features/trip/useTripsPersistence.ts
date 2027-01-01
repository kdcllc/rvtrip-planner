import { useCallback, useEffect, useRef, useState } from 'react'
import type { Trip, TripsState } from '../../domain/trip/types'
import type { VersionedTrip } from '../../types/api'
import {
  loadTrips,
  saveTrip,
  deleteTrip,
  saveTripSelection,
  importTrips,
  type TripsApi,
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

// The signed-in user's trip functions from `tripStorage`, each bound at call time so that tests
// which mock only the named tripStorage exports keep working.
const defaultTripsApi: TripsApi = {
  loadTrips: () => loadTrips(),
  saveTrip: (trip, baseVersion) => saveTrip(trip, baseVersion),
  deleteTrip: (tripId) => deleteTrip(tripId),
  saveTripSelection: (currentTripId) => saveTripSelection(currentTripId),
  importTrips: (trips) => importTrips(trips),
}

type SaveBanner =
  | { kind: 'none' }
  | { kind: 'waking'; editsKept?: boolean }
  | { kind: 'retrying' }
  | { kind: 'error'; message: string }

/** 'saved' also covers "nothing pending"; 'retryable' has a retry scheduled; 'failed' does not. */
type FlushOutcome = 'saved' | 'retryable' | 'failed' | 'session-expired'

/** What a fresh list says about a trip whose save conflicted without a current copy. */
type ReloadCheck =
  | { kind: 'unreadable' }
  | { kind: 'gone' }
  | Exclude<Awaited<ReturnType<TripsApi['loadTrips']>>, { kind: 'loaded' }>

const SESSION_EXPIRED_KEPT = 'Your session expired — sign in again to save. Your edits are kept.'

type UseTripsPersistenceOptions = {
  initialState: TripsState
  /** Server version per trip id (every trip in initialState is already persisted). */
  initialVersions: Record<string, number>
  /** The current-trip id the server already knows about. */
  savedSelection: string | null
  onSessionExpired: () => void | Promise<void>
  onSignOut: () => void | Promise<void>
  /**
   * Where trips are loaded and saved. Default: the signed-in user's trip functions from `tripStorage`.
   * Read once on mount; remount the hook to switch accounts.
   */
  tripsApi?: TripsApi
}

type ImportOutcome =
  // markSaved records `added` as persisted; call it in the same step that adds them to state.
  | { ok: true; added: Trip[]; skippedCount: number; markSaved?: () => void }
  | { ok: false; error: string }

/** Overlays saves confirmed while a load was in flight, so the older load cannot undo them. */
function withNewerSaves(
  loaded: VersionedTrip[],
  versionsBeforeLoad: Record<string, number>,
  versions: Record<string, number>,
  savedTrips: Map<string, Trip>,
): VersionedTrip[] {
  const listed = loaded.map((entry) => {
    const trip = savedTrips.get(entry.trip.id)
    const version = versions[entry.trip.id]
    return trip && version > entry.version ? { ...entry, trip, version } : entry
  })
  const listedIds = new Set(loaded.map((entry) => entry.trip.id))
  for (const [id, version] of Object.entries(versions)) {
    const trip = savedTrips.get(id)
    if (trip && !(id in versionsBeforeLoad) && !listedIds.has(id)) listed.push({ trip, version })
  }
  return listed
}

/**
 * Owns the trips state and everything that saves and syncs it with the server.
 */
export function useTripsPersistence({
  initialState,
  initialVersions,
  savedSelection,
  onSessionExpired,
  onSignOut,
  tripsApi = defaultTripsApi,
}: UseTripsPersistenceOptions) {
  const [api] = useState(tripsApi)
  const [tripsState, setTripsState] = useState<TripsState>(initialState)
  const [saveBanner, setSaveBanner] = useState<SaveBanner>({ kind: 'none' })
  const [conflicts, setConflicts] = useState<Record<string, VersionedTrip | null>>({})
  const [hasUnsaved, setHasUnsaved] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncMessage, setSyncMessage] = useState('')
  const [signOutPrompt, setSignOutPrompt] = useState<{ retryFailed: boolean } | null>(null)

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
  const flushRef = useRef<() => Promise<FlushOutcome>>(async () => 'saved')
  // Trips whose first save may have reached the server (outcome unknown): deleting one needs a DELETE.
  const maybeCreatedRef = useRef<Set<string>>(new Set())
  // Admin mode: a sync (or "Load saved version") removed the trip the editor had open.
  const [focusRemoved, setFocusRemoved] = useState(false)
  const focusRemovalsRef = useRef(0)
  // Admin mode: trips whose stored copy the server cannot read. Never saved again, because the
  // API checks only the version and a save would overwrite the stored row.
  const [unreadableIds, setUnreadableIds] = useState<ReadonlySet<string>>(() => new Set())
  const unreadableRef = useRef<Set<string>>(new Set())
  // Focus moved to another trip: the removal has been dealt with.
  if (focusRemoved && tripsState.currentTripId !== null) setFocusRemoved(false)
  // Trips whose first save is in flight, and those of them deleted before it resolved.
  const creatingRef = useRef<Set<string>>(new Set())
  const deletedWhileCreatingRef = useRef<Set<string>>(new Set())
  // While a sync is loading, the retry timer must not change the refs the merge reads.
  const loadingRef = useRef(false)
  const retrySkippedRef = useRef(false)
  const signOutAttemptRef = useRef(0)
  const unmountedRef = useRef(false)
  const onSessionExpiredRef = useRef(onSessionExpired)
  useEffect(() => {
    onSessionExpiredRef.current = onSessionExpired
  }, [onSessionExpired])

  const hasDirtyTrips = useCallback(
    () =>
      pendingDeletesRef.current.size > 0 ||
      latestStateRef.current.trips.some(
        (trip) =>
          savedTripsRef.current.get(trip.id) !== trip && !unreadableRef.current.has(trip.id),
      ),
    [],
  )
  const needsSave = useCallback(
    () => hasDirtyTrips() || latestStateRef.current.currentTripId !== savedSelectionRef.current,
    [hasDirtyTrips],
  )

  const scheduleRetry = useCallback((retryAfterMs?: number) => {
    const attempt = retryAttemptRef.current
    retryAttemptRef.current += 1
    const delay = Math.min(retryAfterMs ?? RETRY_BASE_MS * 2 ** attempt, RETRY_MAX_MS)
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null
      if (loadingRef.current) retrySkippedRef.current = true
      else void flushRef.current()
    }, delay)
  }, [])

  /** Drops a trip that no longer exists on the server. An admin is never moved on to another one. */
  const forgetTrip = useCallback(
    (tripId: string) => {
      delete versionsRef.current[tripId]
      savedTripsRef.current.delete(tripId)
      maybeCreatedRef.current.delete(tripId)
      if (api.adminEdit && latestStateRef.current.currentTripId === tripId) {
        focusRemovalsRef.current += 1
        setFocusRemoved(true)
      }
      const without = (prev: TripsState): TripsState => {
        const trips = prev.trips.filter((trip) => trip.id !== tripId)
        const fallback = api.adminEdit ? null : (trips[0]?.id ?? null)
        const currentTripId = prev.currentTripId === tripId ? fallback : prev.currentTripId
        return { trips, currentTripId }
      }
      // A running flush reads the ref before the next render.
      latestStateRef.current = without(latestStateRef.current)
      setTripsState(without)
    },
    [api],
  )

  const markUnreadable = useCallback((tripId: string) => {
    if (unreadableRef.current.has(tripId)) return
    unreadableRef.current.add(tripId)
    // Counted like a removal, so a "Done" that discovers it stays to show the notice.
    if (latestStateRef.current.currentTripId === tripId) focusRemovalsRef.current += 1
    if (!unmountedRef.current) setUnreadableIds(new Set(unreadableRef.current))
  }, [])

  /** Un-marks trips a successful load no longer lists as unreadable. */
  const unmarkReadable = useCallback((listed: string[] = []) => {
    let changed = false
    for (const id of [...unreadableRef.current]) {
      if (!listed.includes(id)) changed = unreadableRef.current.delete(id)
    }
    if (changed && !unmountedRef.current) setUnreadableIds(new Set(unreadableRef.current))
  }, [])

  /**
   * A save conflict without a current trip means deleted or unreadable; only a fresh list tells.
   * A failed reload tells nothing, and never signs the user out.
   */
  const reloadShowsUnreadable = useCallback(
    async (tripId: string): Promise<ReloadCheck> => {
      const result = await api
        .loadTrips()
        .catch(() => ({ kind: 'error' as const, message: 'Could not reload your trips.' }))
      if (result.kind !== 'loaded') return result
      unmarkReadable(result.unreadableTripIds)
      if (!result.unreadableTripIds?.includes(tripId)) return { kind: 'gone' }
      markUnreadable(tripId)
      return { kind: 'unreadable' }
    },
    [api, markUnreadable, unmarkReadable],
  )

  const runFlush = useCallback(async (): Promise<FlushOutcome> => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
    let retry = false
    let waking = false
    let editsKept = false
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

    // False means the pass must stop: the session expired.
    const sendDelete = async (id: string): Promise<boolean> => {
      const result = await api.deleteTrip(id)
      if (result.kind === 'saved') {
        pendingDeletesRef.current.delete(id)
        maybeCreatedRef.current.delete(id)
        delete versionsRef.current[id]
        savedTripsRef.current.delete(id)
      } else if (result.kind === 'session-expired') {
        return false
      } else {
        failRetry(result)
      }
      return true
    }

    for (const id of [...pendingDeletesRef.current]) {
      if (!(await sendDelete(id))) return expired()
      if (retry) break
    }

    if (!retry) {
      const dirtyTrips = latestStateRef.current.trips.filter(
        (trip) => savedTripsRef.current.get(trip.id) !== trip && !(trip.id in conflictsRef.current),
      )
      for (const trip of dirtyTrips) {
        // Deleted while an earlier save of this pass was in flight: saving would bring it back.
        if (!latestStateRef.current.trips.some((t) => t.id === trip.id)) continue
        if (unreadableRef.current.has(trip.id)) continue
        const baseVersion = versionsRef.current[trip.id] ?? null
        if (baseVersion === null) creatingRef.current.add(trip.id)
        const result = await api.saveTrip(trip, baseVersion).finally(() => {
          creatingRef.current.delete(trip.id)
        })
        const deleted = deletedWhileCreatingRef.current.delete(trip.id)
        const unknownOutcome =
          result.kind === 'database-waking' || (result.kind === 'error' && result.retryable)
        const exists = result.kind === 'conflict' && result.current !== null
        if (baseVersion === null && (unknownOutcome || exists)) maybeCreatedRef.current.add(trip.id)
        if (deleted && (result.kind === 'saved' || maybeCreatedRef.current.has(trip.id))) {
          pendingDeletesRef.current.add(trip.id)
          if (!(await sendDelete(trip.id))) return expired()
          if (retry) break
        } else if (result.kind === 'saved') {
          versionsRef.current[trip.id] = result.version
          savedTripsRef.current.set(trip.id, trip)
          maybeCreatedRef.current.delete(trip.id)
        } else if (result.kind === 'session-expired') {
          return expired()
        } else if (deleted) {
          continue
        } else if (result.kind === 'conflict' && result.current === null && api.adminEdit) {
          // The owner deleted it: a remote delete, never something to "keep" and re-create.
          // Unless it is only unreadable: then the edits stay on screen.
          const check = await reloadShowsUnreadable(trip.id)
          if (check.kind === 'gone') {
            forgetTrip(trip.id)
          } else if (check.kind === 'session-expired') {
            // Not signed out: that would drop the edits. Stop so no later save does it either.
            hardError = SESSION_EXPIRED_KEPT
            break
          } else if (check.kind !== 'unreadable') {
            editsKept = check.kind === 'database-waking'
            failRetry(check)
            break
          }
        } else if (result.kind === 'conflict') {
          conflictsRef.current = { ...conflictsRef.current, [trip.id]: result.current }
          if (!unmountedRef.current) setConflicts(conflictsRef.current)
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
        const result = await api.saveTripSelection(selection)
        if (result.kind === 'session-expired') return expired()
        if (result.kind === 'database-waking') {
          failRetry(result)
        } else {
          // Best-effort: a non-retryable selection failure is not worth looping on.
          savedSelectionRef.current = selection
        }
      }
    }

    const outcome: FlushOutcome = retry
      ? 'retryable'
      : hardError || hasDirtyTrips()
        ? 'failed'
        : 'saved'
    if (unmountedRef.current) return outcome
    setHasUnsaved(hasDirtyTrips())
    if (retry) {
      scheduleRetry(retryAfterMs)
      setSaveBanner(waking ? { kind: 'waking', editsKept } : { kind: 'retrying' })
    } else {
      retryAttemptRef.current = 0
      setSaveBanner(hardError ? { kind: 'error', message: hardError } : { kind: 'none' })
    }
    return outcome
  }, [api, forgetTrip, hasDirtyTrips, reloadShowsUnreadable, scheduleRetry])

  // Serialises flushes: a caller arriving mid-flush waits, then runs its own pass.
  const flush = useCallback(async (): Promise<FlushOutcome> => {
    while (inFlightRef.current) await inFlightRef.current
    const run = runFlush().catch((): FlushOutcome => {
      if (!unmountedRef.current) {
        setSaveBanner({ kind: 'error', message: 'Could not save your trips.' })
      }
      return 'failed'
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

  const clearTimers = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
  }, [])

  // Sign out: flush any unsaved work BEFORE logging out (the cookie dies with logout). If some
  // of it cannot be saved, ask instead of dropping it.
  const attemptSignOut = useCallback(
    async (isRetry: boolean) => {
      const attempt = (signOutAttemptRef.current += 1)
      clearTimers()
      if (needsSave() || inFlightRef.current) {
        const removals = focusRemovalsRef.current
        const outcome = await flush()
        if (outcome === 'session-expired') return
        // Cancelled or superseded while saving.
        if (attempt !== signOutAttemptRef.current) return
        if (outcome !== 'saved') {
          setSignOutPrompt({ retryFailed: isRetry })
          return
        }
        // Admin "Done": the trip turned out to be deleted. The deleted signal leaves instead,
        // with its notice.
        if (focusRemovalsRef.current !== removals) {
          setSignOutPrompt(null)
          return
        }
      }
      setSignOutPrompt(null)
      await onSignOut()
    },
    [clearTimers, flush, needsSave, onSignOut],
  )

  const handleSignOutClick = useCallback(() => attemptSignOut(false), [attemptSignOut])
  const retrySignOut = useCallback(() => attemptSignOut(true), [attemptSignOut])

  const signOutAnyway = useCallback(async () => {
    signOutAttemptRef.current += 1
    clearTimers()
    setSignOutPrompt(null)
    await onSignOut()
  }, [clearTimers, onSignOut])

  const cancelSignOut = useCallback(() => {
    signOutAttemptRef.current += 1
    setSignOutPrompt(null)
    // Sign-out stopped the pending timers; keep unsaved work moving.
    if (needsSave() && !retryTimerRef.current && !inFlightRef.current) void flush()
  }, [flush, needsSave])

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
  // Checked at unload time: edits to an unreadable trip count too, though they are never saved.
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const unsaved =
        pendingDeletesRef.current.size > 0 ||
        latestStateRef.current.trips.some((trip) => savedTripsRef.current.get(trip.id) !== trip)
      if (!unsaved) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])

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
      } else if (api.adminEdit) {
        void reloadShowsUnreadable(tripId).then((check) => {
          if (check.kind === 'gone') forgetTrip(tripId)
          if (check.kind === 'gone' || check.kind === 'unreadable' || unmountedRef.current) return
          if (check.kind === 'session-expired') {
            setSaveBanner({ kind: 'error', message: SESSION_EXPIRED_KEPT })
            return
          }
          const waking = check.kind === 'database-waking'
          setSaveBanner(waking ? { kind: 'waking', editsKept: true } : { kind: 'retrying' })
          if (!retryTimerRef.current) {
            const seconds = waking ? check.retryAfterSeconds : undefined
            scheduleRetry(seconds === undefined ? undefined : seconds * 1000)
          }
        })
      } else {
        forgetTrip(tripId)
      }
    },
    [api, clearConflict, forgetTrip, reloadShowsUnreadable, scheduleRetry],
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
      let retryPaused = false
      try {
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current)
          saveTimerRef.current = null
        }
        const outcome = await flush()
        if (outcome === 'session-expired') return
        if (mode === 'auto' && needsSave()) return

        if (retryTimerRef.current) {
          clearTimeout(retryTimerRef.current)
          retryTimerRef.current = null
          retryPaused = true
        }
        loadingRef.current = true
        const versionsBeforeLoad = { ...versionsRef.current }
        const snapshot = latestStateRef.current
        let result = await api.loadTrips()
        for (let wake = 0; result.kind === 'database-waking' && wake < MAX_WAKE_RETRIES; wake += 1) {
          const delay = Math.min(
            (result.retryAfterSeconds ?? DEFAULT_WAKE_DELAY_MS / 1000) * 1000,
            MAX_WAKE_DELAY_MS,
          )
          await new Promise<void>((resolve) => setTimeout(resolve, delay))
          if (unmountedRef.current) return
          result = await api.loadTrips()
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
        // Edits held back while a trip was unreadable: the merge must neither confirm nor replace
        // them. Collected before un-marking, so a trip that is readable again keeps them too.
        const held = latestStateRef.current.trips
          .filter(
            (trip) =>
              unreadableRef.current.has(trip.id) && savedTripsRef.current.get(trip.id) !== trip,
          )
          .map((trip) => ({
            trip,
            saved: savedTripsRef.current.get(trip.id),
            version: versionsRef.current[trip.id],
          }))
        unmarkReadable(result.unreadableTripIds)
        const focusedId = latestStateRef.current.currentTripId
        if (
          focusedId !== null &&
          !result.trips.some((entry) => entry.trip.id === focusedId) &&
          result.unreadableTripIds?.includes(focusedId)
        ) {
          markUnreadable(focusedId)
        }
        // An unreadable trip is not gone: the merge sees the local copy in its place.
        const kept = latestStateRef.current.trips
          .filter((trip) => unreadableRef.current.has(trip.id))
          .map((trip) => ({ trip, version: versionsRef.current[trip.id] }))
        const serverTrips = withNewerSaves(
          result.trips,
          versionsBeforeLoad,
          versionsRef.current,
          savedTripsRef.current,
        ).filter((entry) => !unreadableRef.current.has(entry.trip.id))
        const merged = mergeServerTrips({
          local: latestStateRef.current,
          savedTrips: savedTripsRef.current,
          versions: versionsRef.current,
          pendingDeletes: pendingDeletesRef.current,
          server: {
            trips: [...serverTrips, ...kept],
            currentTripId: result.currentTripId,
          },
          keepFocus: api.adminEdit,
        })
        for (const { trip, saved, version } of held) {
          if (!saved || !merged.state.trips.some((t) => t.id === trip.id)) continue
          merged.state.trips = merged.state.trips.map((t) => (t.id === trip.id ? trip : t))
          // The old base version: a server copy that moved on raises a conflict on save.
          merged.savedTrips.set(trip.id, saved)
          merged.versions[trip.id] = version
          merged.overwritten = merged.overwritten.filter((name) => name !== trip.name)
        }
        if (api.adminEdit && snapshot.currentTripId !== null && merged.state.currentTripId === null) {
          setFocusRemoved(true)
        }
        versionsRef.current = merged.versions
        savedTripsRef.current = merged.savedTrips
        savedSelectionRef.current =
          merged.state.currentTripId !== null &&
          result.currentTripId === merged.state.currentTripId
            ? merged.state.currentTripId
            : result.currentTripId
        conflictsRef.current = {}
        setConflicts({})
        latestStateRef.current = merged.state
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
        loadingRef.current = false
        if (retrySkippedRef.current) {
          retrySkippedRef.current = false
          retryPaused = true
        }
        if (retryPaused && !retryTimerRef.current && !unmountedRef.current) {
          if (needsSave()) {
            scheduleRetry()
          } else {
            retryAttemptRef.current = 0
            setSaveBanner({ kind: 'none' })
          }
        }
        syncRunningRef.current = false
        lastSyncAtRef.current = Date.now()
        if (!unmountedRef.current) setIsSyncing(false)
      }
    },
    [api, flush, markUnreadable, needsSave, scheduleRetry, unmarkReadable],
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
      if (creatingRef.current.has(tripId)) {
        // The DELETE is sent once the first save resolves.
        deletedWhileCreatingRef.current.add(tripId)
      } else if (tripId in versionsRef.current || maybeCreatedRef.current.has(tripId)) {
        pendingDeletesRef.current.add(tripId)
      }
      if (tripId in conflictsRef.current) clearConflict(tripId)
    },
    [clearConflict],
  )

  // Import trips into the account (database); the caller merges `added` into local state.
  const importIntoAccount = useCallback(async (trips: Trip[]): Promise<ImportOutcome> => {
    const result = await api.importTrips(trips)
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
    const markSaved = () => {
      for (const trip of added) {
        versionsRef.current[trip.id] = 1
        savedTripsRef.current.set(trip.id, trip)
      }
    }
    return { ok: true, added, skippedCount: result.skipped.length, markSaved }
  }, [api])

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
    signOutPrompt,
    retrySignOut,
    signOutAnyway,
    cancelSignOut,
    handleKeepMine,
    handleLoadSaved,
    recordTripDelete,
    importIntoAccount,
    notifySessionExpired,
    focusedTripDeletedRemotely: focusRemoved,
    focusedTripUnreadable:
      tripsState.currentTripId !== null && unreadableIds.has(tripsState.currentTripId),
  }
}
