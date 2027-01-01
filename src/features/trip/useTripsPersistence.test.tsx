import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Trip, TripsState } from '../../domain/trip/types'
import * as storage from '../../services/storage/tripStorage'
import { RETRY_BASE_MS, RETRY_MAX_MS, SAVE_DEBOUNCE_MS } from './plannerTiming'
import { useTripsPersistence } from './useTripsPersistence'

vi.mock('../../services/storage/tripStorage', () => ({
  loadTrips: vi.fn(),
  saveTrip: vi.fn(),
  deleteTrip: vi.fn(),
  saveTripSelection: vi.fn(),
  importTrips: vi.fn(),
}))

const saveTrip = vi.mocked(storage.saveTrip)
const deleteTrip = vi.mocked(storage.deleteTrip)
const loadTrips = vi.mocked(storage.loadTrips)

const trip = (id: string, name = id) => ({ id, name, stops: [], updatedAt: 'old' }) as unknown as Trip
const failure = { kind: 'error', message: 'offline', retryable: true } as const

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const setup = () => {
  const initialState: TripsState = { trips: [trip('t1')], currentTripId: 't1' }
  const initialVersions = { t1: 1 }
  const onSignOut = vi.fn()
  const onSessionExpired = vi.fn()
  const view = renderHook(() =>
    useTripsPersistence({
      initialState,
      initialVersions,
      savedSelection: 't1',
      onSignOut,
      onSessionExpired,
    }),
  )
  const hook = () => view.result.current
  const add = (next: Trip) =>
    act(() => hook().setTripsState((prev) => ({ ...prev, trips: [...prev.trips, next] })))
  const rename = (name: string) =>
    act(() => hook().setTripsState((prev) => ({ ...prev, trips: [trip('t1', name)] })))
  const remove = (id: string) =>
    act(() => {
      hook().recordTripDelete(id)
      hook().setTripsState((prev) => ({ ...prev, trips: prev.trips.filter((t) => t.id !== id) }))
    })
  return { hook, add, rename, remove, onSignOut }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  saveTrip.mockResolvedValue({ kind: 'saved', version: 2 })
  deleteTrip.mockResolvedValue({ kind: 'saved' })
  vi.mocked(storage.saveTripSelection).mockResolvedValue({ kind: 'saved' })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('delete during first save', () => {
  it('sends the DELETE after the save resolves, and the trip stays gone', async () => {
    const save = deferred<Awaited<ReturnType<typeof storage.saveTrip>>>()
    saveTrip.mockReturnValueOnce(save.promise)
    const view = setup()
    view.add(trip('new'))
    await advance(SAVE_DEBOUNCE_MS)
    view.remove('new')
    expect(deleteTrip).not.toHaveBeenCalled()
    await act(async () => save.resolve({ kind: 'saved', version: 1 }))
    await advance(SAVE_DEBOUNCE_MS)
    expect(deleteTrip.mock.calls).toEqual([['new']])
    expect(view.hook().hasUnsaved).toBe(false)
  })

  it('sends no DELETE for a never-saved trip with no save in flight', async () => {
    const view = setup()
    view.add(trip('new'))
    view.remove('new')
    await advance(SAVE_DEBOUNCE_MS)
    expect(saveTrip).not.toHaveBeenCalled()
    expect(deleteTrip).not.toHaveBeenCalled()
  })
})

describe('delete after an ambiguous first save', () => {
  it('sends the DELETE when the response was lost after the delete', async () => {
    const save = deferred<Awaited<ReturnType<typeof storage.saveTrip>>>()
    saveTrip.mockReturnValueOnce(save.promise)
    const view = setup()
    view.add(trip('new'))
    await advance(SAVE_DEBOUNCE_MS)
    view.remove('new')
    await act(async () => save.resolve(failure))
    await advance(SAVE_DEBOUNCE_MS)
    expect(deleteTrip.mock.calls).toEqual([['new']])
    expect(view.hook().hasUnsaved).toBe(false)
  })

  it('sends the DELETE when the response was lost before the delete', async () => {
    saveTrip.mockResolvedValue(failure)
    const view = setup()
    view.add(trip('new'))
    await advance(SAVE_DEBOUNCE_MS)
    view.remove('new')
    await advance(SAVE_DEBOUNCE_MS)
    expect(deleteTrip.mock.calls).toEqual([['new']])
  })

  it('sends the DELETE when the first save conflicted with an existing row', async () => {
    saveTrip.mockResolvedValue({ kind: 'conflict', current: { trip: trip('new'), version: 1 } })
    const view = setup()
    view.add(trip('new'))
    await advance(SAVE_DEBOUNCE_MS)
    view.remove('new')
    await advance(SAVE_DEBOUNCE_MS)
    expect(deleteTrip.mock.calls).toEqual([['new']])
  })

  it('sends no DELETE when the server rejected the first save', async () => {
    saveTrip.mockResolvedValue({ kind: 'error', message: 'too big', retryable: false })
    const view = setup()
    view.add(trip('new'))
    await advance(SAVE_DEBOUNCE_MS)
    view.remove('new')
    await advance(SAVE_DEBOUNCE_MS)
    expect(deleteTrip).not.toHaveBeenCalled()
  })
})

describe('open trip removed remotely', () => {
  let saveTripMock = vi.fn()
  let onSignOutMock = vi.fn()
  const setupWith = (adminEdit: boolean) => {
    saveTripMock = vi.fn().mockResolvedValue({ kind: 'conflict', current: null })
    onSignOutMock = vi.fn()
    const tripsApi: storage.TripsApi = {
      adminEdit,
      loadTrips: vi.fn().mockResolvedValue({
        kind: 'loaded',
        trips: [{ trip: trip('t2'), version: 1 }],
        currentTripId: 't2',
      }),
      saveTrip: saveTripMock,
      deleteTrip: vi.fn(),
      saveTripSelection: vi.fn().mockResolvedValue({ kind: 'saved' }),
      importTrips: vi.fn(),
    }
    const initialState: TripsState = { trips: [trip('t1'), trip('t2')], currentTripId: 't1' }
    return renderHook(() =>
      useTripsPersistence({
        initialState,
        initialVersions: { t1: 1, t2: 1 },
        savedSelection: 't1',
        onSignOut: onSignOutMock,
        onSessionExpired: vi.fn(),
        tripsApi,
      }),
    )
  }

  it('leaves no trip open in admin mode and reports it until the focus changes', async () => {
    const view = setupWith(true)
    await act(() => view.result.current.syncTrips('auto'))
    await advance(SAVE_DEBOUNCE_MS)
    await act(() => view.result.current.syncTrips('auto'))
    expect(view.result.current.tripsState.currentTripId).toBeNull()
    expect(view.result.current.focusedTripDeletedRemotely).toBe(true)
    act(() => view.result.current.setTripsState((prev) => ({ ...prev, currentTripId: 't2' })))
    expect(view.result.current.focusedTripDeletedRemotely).toBe(false)
    act(() => view.result.current.setTripsState((prev) => ({ ...prev, currentTripId: null })))
    expect(view.result.current.focusedTripDeletedRemotely).toBe(false)
  })

  it('treats a 409 with no current copy as a remote delete, without prompting or re-creating', async () => {
    const view = setupWith(true)
    act(() =>
      view.result.current.setTripsState((prev) => ({
        ...prev,
        trips: [trip('t1', 'mine'), prev.trips[1]],
      })),
    )
    await advance(SAVE_DEBOUNCE_MS)
    expect(view.result.current.conflicts).toEqual({})
    expect(view.result.current.tripsState.trips.map((t) => t.id)).toEqual(['t2'])
    expect(view.result.current.tripsState.currentTripId).toBeNull()
    expect(view.result.current.focusedTripDeletedRemotely).toBe(true)
    expect(view.result.current.hasUnsaved).toBe(false)
    await advance(RETRY_MAX_MS)
    expect(saveTripMock).toHaveBeenCalledTimes(1)
  })

  it('does not sign out from "Done" when that save finds the trip deleted', async () => {
    const view = setupWith(true)
    act(() =>
      view.result.current.setTripsState((prev) => ({
        ...prev,
        trips: [trip('t1', 'mine'), prev.trips[1]],
      })),
    )
    await act(() => view.result.current.handleSignOutClick())
    expect(onSignOutMock).not.toHaveBeenCalled()
    expect(view.result.current.focusedTripDeletedRemotely).toBe(true)
  })

  it('moves to another trip for the account owner', async () => {
    const view = setupWith(false)
    await act(() => view.result.current.syncTrips('auto'))
    expect(view.result.current.tripsState.currentTripId).toBe('t2')
    expect(view.result.current.focusedTripDeletedRemotely).toBe(false)
  })
})

describe('unreadable focused trip in admin mode', () => {
  const setupUnreadable = () => {
    const tripsApi: storage.TripsApi & Record<'loadTrips' | 'saveTrip', ReturnType<typeof vi.fn>> = {
      adminEdit: true,
      loadTrips: vi.fn().mockResolvedValue({
        kind: 'loaded',
        trips: [{ trip: trip('t2'), version: 1 }],
        currentTripId: null,
        unreadableTripIds: ['t1'],
      }),
      saveTrip: vi.fn().mockResolvedValue({ kind: 'conflict', current: null }),
      deleteTrip: vi.fn(),
      saveTripSelection: vi.fn().mockResolvedValue({ kind: 'saved' }),
      importTrips: vi.fn(),
    }
    const onSignOut = vi.fn()
    const onSessionExpired = vi.fn()
    const initialState: TripsState = { trips: [trip('t1'), trip('t2')], currentTripId: 't1' }
    const view = renderHook(() =>
      useTripsPersistence({
        initialState,
        initialVersions: { t1: 1, t2: 1 },
        savedSelection: 't1',
        onSignOut,
        onSessionExpired,
        tripsApi,
      }),
    )
    const hook = () => view.result.current
    const rename = (name: string) =>
      act(() =>
        hook().setTripsState((prev) => ({ ...prev, trips: [trip('t1', name), prev.trips[1]] })),
      )
    return { hook, rename, tripsApi, onSignOut, onSessionExpired }
  }

  const expectKept = (view: ReturnType<typeof setupUnreadable>, name: string) => {
    expect(view.hook().focusedTripUnreadable).toBe(true)
    expect(view.hook().focusedTripDeletedRemotely).toBe(false)
    expect(view.hook().tripsState.currentTripId).toBe('t1')
    expect(view.hook().tripsState.trips.find((t) => t.id === 't1')?.name).toBe(name)
    expect(view.hook().hasUnsaved).toBe(false)
  }

  it('keeps the trip on refresh and never saves it', async () => {
    const view = setupUnreadable()
    await act(() => view.hook().syncTrips('manual'))
    expectKept(view, 't1')
    view.rename('mine')
    await advance(RETRY_MAX_MS)
    await act(async () => void (await view.hook().flush()))
    await act(() => view.hook().syncTrips('manual'))
    await act(() => view.hook().handleSignOutClick())
    expectKept(view, 'mine')
    expect(view.tripsApi.saveTrip).not.toHaveBeenCalled()
    expect(view.onSignOut).toHaveBeenCalledTimes(1)
  })

  it('reloads on a save conflict with no current copy, keeps the edits and stops saving', async () => {
    const view = setupUnreadable()
    view.rename('mine')
    expect(view.hook().focusedTripUnreadable).toBe(false)
    await advance(SAVE_DEBOUNCE_MS)
    expect(view.tripsApi.loadTrips).toHaveBeenCalledTimes(1)
    expectKept(view, 'mine')
    view.rename('again')
    await advance(RETRY_MAX_MS)
    await act(() => view.hook().handleSignOutClick())
    expect(view.tripsApi.saveTrip).toHaveBeenCalledTimes(1)
    expect(view.onSignOut).toHaveBeenCalledTimes(1)
  })

  it('stays when "Done" is what finds it unreadable, and leaves on the next one', async () => {
    const view = setupUnreadable()
    view.rename('mine')
    await act(() => view.hook().handleSignOutClick())
    expect(view.onSignOut).not.toHaveBeenCalled()
    expectKept(view, 'mine')
    await act(() => view.hook().handleSignOutClick())
    expect(view.onSignOut).toHaveBeenCalledTimes(1)
    expect(view.tripsApi.saveTrip).toHaveBeenCalledTimes(1)
  })

  const unloadBlocked = () => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }

  const unknownOutcomes = [
    ['database waking', { kind: 'database-waking' }, { kind: 'waking', editsKept: true }],
    [
      'session expired',
      { kind: 'session-expired' },
      { kind: 'error', message: 'Your session expired — sign in again to save. Your edits are kept.' },
    ],
    ['network error', { kind: 'error', message: 'offline' }, { kind: 'retrying' }],
  ] as const

  it.each(unknownOutcomes)(
    'keeps the edits when the conflict reload hits %s',
    async (_name, reload, banner) => {
      const view = setupUnreadable()
      view.tripsApi.loadTrips.mockResolvedValue(reload)
      view.rename('mine')
      await advance(SAVE_DEBOUNCE_MS)
      expect(view.hook().saveBanner).toEqual(banner)
      expect(view.hook().tripsState.trips.find((t) => t.id === 't1')?.name).toBe('mine')
      expect(view.hook().focusedTripDeletedRemotely).toBe(false)
      expect(view.hook().hasUnsaved).toBe(true)
      expect(view.onSessionExpired).not.toHaveBeenCalled()
      expect(unloadBlocked()).toBe(true)
      await act(async () => void (await view.hook().flush()))
      expect(view.tripsApi.loadTrips).toHaveBeenCalledTimes(2)
    },
  )

  it('retries a waking reload after Retry-After', async () => {
    const view = setupUnreadable()
    view.tripsApi.loadTrips.mockResolvedValue({ kind: 'database-waking', retryAfterSeconds: 7 })
    view.rename('mine')
    await advance(SAVE_DEBOUNCE_MS)
    await advance(6999)
    expect(view.tripsApi.loadTrips).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(view.tripsApi.loadTrips).toHaveBeenCalledTimes(2)
  })

  it.each(unknownOutcomes)(
    'keeps the trip when "Load saved version" hits %s',
    async (_name, reload, banner) => {
      const view = setupUnreadable()
      view.tripsApi.loadTrips.mockResolvedValue(reload)
      await act(async () => view.hook().handleLoadSaved('t1'))
      expect(view.hook().tripsState.trips.map((t) => t.id)).toEqual(['t1', 't2'])
      expect(view.hook().focusedTripDeletedRemotely).toBe(false)
      expect(view.hook().saveBanner).toEqual(banner)
      expect(view.onSessionExpired).not.toHaveBeenCalled()
    },
  )

  it('forgets the trip when the reload no longer lists it', async () => {
    const view = setupUnreadable()
    view.tripsApi.loadTrips.mockResolvedValue({ kind: 'loaded', trips: [], currentTripId: null })
    view.rename('mine')
    await advance(SAVE_DEBOUNCE_MS)
    expect(view.hook().focusedTripDeletedRemotely).toBe(true)
    expect(view.hook().tripsState.trips.map((t) => t.id)).toEqual(['t2'])
  })

  it('keeps unreadable edits unconfirmed across a sync', async () => {
    const view = setupUnreadable()
    view.rename('mine')
    await advance(SAVE_DEBOUNCE_MS)
    await act(() => view.hook().syncTrips('manual'))
    await act(() => view.hook().syncTrips('manual'))
    expectKept(view, 'mine')
    expect(unloadBlocked()).toBe(true)
  })

  it('saves the held edits on their old version once a sync finds the trip readable', async () => {
    const view = setupUnreadable()
    view.rename('mine')
    await advance(SAVE_DEBOUNCE_MS)
    await act(() => view.hook().syncTrips('manual'))
    view.tripsApi.loadTrips.mockResolvedValue({
      kind: 'loaded',
      trips: [
        { trip: trip('t1', 'server'), version: 2 },
        { trip: trip('t2'), version: 1 },
      ],
      currentTripId: null,
    })
    const current = { trip: trip('t1', 'server'), version: 2 }
    view.tripsApi.saveTrip.mockResolvedValue({ kind: 'conflict', current })
    await act(() => view.hook().syncTrips('manual'))
    expect(view.hook().syncMessage).toMatch(/^Synced at/)
    await advance(SAVE_DEBOUNCE_MS)
    expect(view.tripsApi.saveTrip).toHaveBeenLastCalledWith(trip('t1', 'mine'), 1)
    expect(view.hook().tripsState.trips.find((t) => t.id === 't1')?.name).toBe('mine')
    expect(view.hook().conflicts).toEqual({ t1: current })
    expect(unloadBlocked()).toBe(true)
  })

  it('warns on unload for unreadable edits and clears the mark after a clean reload', async () => {
    const view = setupUnreadable()
    expect(unloadBlocked()).toBe(false)
    view.rename('mine')
    await advance(SAVE_DEBOUNCE_MS)
    expectKept(view, 'mine')
    expect(unloadBlocked()).toBe(true)
    view.tripsApi.loadTrips.mockResolvedValue({
      kind: 'loaded',
      trips: [
        { trip: trip('t1', 'server'), version: 2 },
        { trip: trip('t2'), version: 1 },
      ],
      currentTripId: null,
    })
    await act(() => view.hook().syncTrips('manual'))
    expect(view.hook().focusedTripUnreadable).toBe(false)
  })
})

describe('syncTrips', () => {
  const loaded = (version: number, name: string) => ({
    kind: 'loaded' as const,
    trips: [{ trip: trip('t1', name), version }],
    currentTripId: 't1',
  })

  it('holds the retry timer while loading and retries afterwards if still dirty', async () => {
    saveTrip.mockResolvedValue(failure)
    const load = deferred<Awaited<ReturnType<typeof storage.loadTrips>>>()
    loadTrips.mockReturnValueOnce(load.promise)
    const view = setup()
    view.rename('mine')
    await advance(SAVE_DEBOUNCE_MS)
    act(() => void view.hook().syncTrips('manual'))
    await advance(0)
    const calls = saveTrip.mock.calls.length
    await advance(RETRY_BASE_MS * 20)
    expect(saveTrip).toHaveBeenCalledTimes(calls)
    await act(async () => load.resolve({ kind: 'error', message: 'nope' }))
    await advance(RETRY_BASE_MS * 20)
    expect(saveTrip.mock.calls.length).toBeGreaterThan(calls)
  })

  it('does not overwrite a version saved during the load with the older loaded one', async () => {
    saveTrip.mockResolvedValueOnce({
      kind: 'conflict',
      current: { trip: trip('t1', 'theirs'), version: 5 },
    })
    const load = deferred<Awaited<ReturnType<typeof storage.loadTrips>>>()
    loadTrips.mockReturnValueOnce(load.promise)
    const view = setup()
    view.rename('mine')
    await advance(SAVE_DEBOUNCE_MS)
    act(() => void view.hook().syncTrips('manual'))
    await advance(0)
    saveTrip.mockResolvedValue({ kind: 'saved', version: 6 })
    await act(async () => view.hook().handleKeepMine('t1'))
    await act(async () => load.resolve(loaded(5, 'theirs')))
    expect(view.hook().tripsState.trips[0].name).toBe('mine')
    view.rename('next')
    await advance(SAVE_DEBOUNCE_MS)
    expect(saveTrip).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'next' }), 6)
  })
})

describe('sign out', () => {
  it('signs out at once when nothing is unsaved', async () => {
    const view = setup()
    await act(() => view.hook().handleSignOutClick())
    expect(view.onSignOut).toHaveBeenCalledTimes(1)
    expect(view.hook().signOutPrompt).toBeNull()
  })

  it('does not ask when the session expired', async () => {
    saveTrip.mockResolvedValue({ kind: 'session-expired' })
    const view = setup()
    view.rename('mine')
    await act(() => view.hook().handleSignOutClick())
    expect(view.hook().signOutPrompt).toBeNull()
    expect(view.onSignOut).not.toHaveBeenCalled()
  })

  it('asks after a hard failure', async () => {
    saveTrip.mockResolvedValue({ kind: 'error', message: 'too big', retryable: false })
    const view = setup()
    view.rename('mine')
    await act(() => view.hook().handleSignOutClick())
    expect(view.hook().signOutPrompt).toEqual({ retryFailed: false })
    expect(view.onSignOut).not.toHaveBeenCalled()
  })
})

describe('import', () => {
  it('records imported trips as saved only when markSaved is called', async () => {
    vi.mocked(storage.importTrips).mockResolvedValue({ kind: 'imported', imported: ['imp'], skipped: [] })
    const view = setup()
    const result = await act(() => view.hook().importIntoAccount([trip('imp')]))
    if (!result.ok) throw new Error('import failed')
    act(() => view.hook().recordTripDelete('imp'))
    act(() => result.markSaved?.())
    view.add(result.added[0])
    await advance(SAVE_DEBOUNCE_MS)
    expect(saveTrip).not.toHaveBeenCalled()
    expect(deleteTrip).not.toHaveBeenCalled()
  })
})

describe('injected TripsApi', () => {
  it('loads and saves through it, not through tripStorage', async () => {
    const tripsApi: storage.TripsApi = {
      loadTrips: vi.fn().mockResolvedValue({
        kind: 'loaded',
        trips: [{ trip: trip('t1', 'mine'), version: 2 }],
        currentTripId: 't1',
      }),
      saveTrip: vi.fn().mockResolvedValue({ kind: 'saved', version: 2 }),
      deleteTrip: vi.fn(),
      saveTripSelection: vi.fn(),
      importTrips: vi.fn(),
    }
    const initialState: TripsState = { trips: [trip('t1')], currentTripId: 't1' }
    const view = renderHook(() =>
      useTripsPersistence({
        initialState,
        initialVersions: { t1: 1 },
        savedSelection: 't1',
        onSignOut: vi.fn(),
        onSessionExpired: vi.fn(),
        tripsApi,
      }),
    )
    act(() => view.result.current.setTripsState((prev) => ({ ...prev, trips: [trip('t1', 'mine')] })))
    await advance(SAVE_DEBOUNCE_MS)
    await act(() => view.result.current.syncTrips('manual'))
    expect(tripsApi.saveTrip).toHaveBeenCalledWith(trip('t1', 'mine'), 1)
    expect(tripsApi.loadTrips).toHaveBeenCalledTimes(1)
    expect(saveTrip).not.toHaveBeenCalled()
    expect(loadTrips).not.toHaveBeenCalled()
  })
})
