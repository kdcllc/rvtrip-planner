import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Planner } from '../../app/Planner'
import { VehicleSettingsProvider } from '../../hooks/VehicleSettingsProvider'
import { apiGet, apiPut, apiRequest } from '../../services/auth/apiClient'
import { geocodeAddress } from '../../services/geocoding/geocodingService'
import { computeRoute } from '../../services/maps/routesService'
import { AUTO_SYNC_MIN_INTERVAL_MS, RETRY_MAX_MS, SAVE_DEBOUNCE_MS } from '../trip/plannerTiming'
import { useTripsPersistence } from '../trip/useTripsPersistence'

vi.mock('../trip/useTripsPersistence', { spy: true })
vi.mock('../../services/auth/apiClient', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
  apiDelete: vi.fn(),
  apiRequest: vi.fn(),
}))
vi.mock('../map/TripMap', () => ({ TripMap: () => null }))
vi.mock('../../components/common/ThemeToggle', () => ({ ThemeToggle: () => null }))
vi.mock('../../components/common/VersionLabel', () => ({ VersionLabel: () => null }))
vi.mock('../../hooks/useVehicleProfileSync', () => ({ useVehicleProfileSync: () => {} }))
vi.mock('../../services/geocoding/autocompleteService', () => ({
  fetchAutocompleteSuggestions: vi.fn(async () => ({ suggestions: [] })),
}))
vi.mock('../../services/geocoding/geocodingService', () => ({ geocodeAddress: vi.fn() }))
vi.mock('../../services/maps/openSourceRouting', () => ({
  createOpenSourceRoutingProvider: vi.fn(() => ({ id: 'fake' })),
}))
vi.mock('../../services/maps/routesService', () => ({
  setRoutingProvider: vi.fn(),
  computeRoute: vi.fn(),
}))
vi.mock('../../services/gas/gasPriceService', () => ({
  gasPriceService: {
    getPriceForState: vi.fn(async () => ({ state: 'UT', pricePerGallon: 4, source: 'test' })),
  },
}))
vi.mock('../../services/weather/weatherService', () => ({
  fetchStopForecast: vi.fn(() => new Promise(() => {})),
  makeForecastCacheKey: (stop: { id: string }) => stop.id,
}))

const owner = { id: 'u2', email: 'owner@x.test' }
const trip = { id: 't9', name: 'Their trip', stops: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' }
const ok = (data: unknown) => ({ kind: 'success', data }) as never

const stop = (id: string, over: object = {}) => ({
  id,
  label: id,
  address: `${id} street, Moab, UT`,
  location: { lat: 38, lng: -109 },
  startDate: '2026-06-01',
  endDate: '2026-06-02',
  status: 'ready',
  ...over,
})
// Two located neighbours without a distance, one stop without coordinates, one stale cost.
const staleStops = [
  stop('a'),
  stop('b', { location: { lat: 39, lng: -110 } }),
  stop('c', { location: undefined, status: 'idle' }),
  // Priced only because it has a distance, so a recalculation would replace the 999.
  stop('d', { distanceFromPreviousMeters: 160934, estimatedFuelCost: 999 }),
]

const onSignOut = vi.fn()

const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getAllByRole('button', { name })[0])
  })
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const escape = () =>
  act(async () => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  })

const openEditor = async (stops: object[] = [], others: object[] = []) => {
  vi.mocked(apiGet).mockImplementation(async (path: string) => {
    if (path === '/api/manage/users') return ok({ users: [owner] })
    if (path === '/api/manage/users/u2/trips') {
      const trips = [{ trip: { ...trip, stops }, version: 3 }, ...others]
      return ok({ owner, trips, deletedTrips: [], currentTripId: null })
    }
    return { kind: 'error', status: 404, error: 'none' } as never
  })
  render(
    <VehicleSettingsProvider>
      <Planner
        initialState={{ trips: [], currentTripId: null }}
        initialVersions={{}}
        savedSelection={null}
        notice=""
        isAdmin
        userEmail="admin@x.test"
        onSessionExpired={vi.fn()}
        onSignOut={onSignOut}
      />
    </VehicleSettingsProvider>
  )
  await click('Admin')
  await click('Trips')
  await act(async () => {
    fireEvent.change(screen.getByLabelText('User'), { target: { value: 'u2' } })
  })
  await click('Edit')
}

/** Reordering stops is an explicit edit; open the editor with at least two stops. */
const dirtyTrip = () => click('Move stop down')

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
  window.localStorage.clear()
  window.localStorage.setItem('routesEnabled', 'true')
  vi.mocked(geocodeAddress).mockResolvedValue({ location: { lat: 40, lng: -111 } } as never)
  vi.mocked(computeRoute).mockResolvedValue({ polyline: '', distanceMeters: 4200, duration: '60s' })
  vi.mocked(apiPut).mockResolvedValue(ok({ version: 4 }))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe('admin trip editor', () => {
  it('shows the banner and hides account-level controls', async () => {
    await openEditor()
    expect(screen.getByText(/Editing owner@x.test's trip — changes save to their account/)).toBeTruthy()
    expect(screen.getByText("Costs shown are owner@x.test's saved estimates; their vehicle is locked.")).toBeTruthy()
    // The hidden outer planner keeps its own copies, so count only visible controls.
    for (const name of ['Sign out', 'Admin', 'Sync']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    await click('More actions')
    expect(screen.queryByRole('menuitem', { name: 'Load trip' })).toBeNull()
    expect(screen.getByRole('menuitem', { name: 'Print / PDF' })).toBeTruthy()
    expect(screen.queryByText('Their trip', { selector: 'button *' })).toBeNull()
  })

  it('keeps Back and the menu unreachable while editing, also on Escape', async () => {
    await openEditor()
    expect(screen.queryByRole('button', { name: 'Back to planner' })).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Admin' })).toBeNull()
    await escape()
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy()
  })

  it('asks before discarding a dirty stop drawer on Escape and stays in the editor', async () => {
    await openEditor()
    await click('Add stop')
    fireEvent.change(screen.getByLabelText(/^Address/), { target: { value: 'Moab' } })
    await escape()
    expect(screen.getByText('Discard changes?')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Done', hidden: true })).toBeTruthy()
  })

  it('sends no save when a trip is opened and left without edits', async () => {
    await openEditor(staleStops)
    await tick(SAVE_DEBOUNCE_MS + 2000)
    await click('Done')
    expect(apiPut).not.toHaveBeenCalled()
    expect(screen.getByRole('navigation', { name: 'Admin' })).toBeTruthy()
    expect(geocodeAddress).not.toHaveBeenCalled()
    expect(computeRoute).not.toHaveBeenCalled()
  })

  it('sends exactly one save for one explicit edit', async () => {
    await openEditor(staleStops)
    await dirtyTrip()
    await tick(SAVE_DEBOUNCE_MS + 2000)
    await click('Done')
    expect(apiPut).toHaveBeenCalledTimes(1)
  })

  it('saves to the admin route with the version and flushes on Done', async () => {
    await openEditor(staleStops)
    await dirtyTrip()
    expect(apiPut).not.toHaveBeenCalled()
    await click('Done')
    expect(apiPut).toHaveBeenCalledWith(
      '/api/manage/users/u2/trips/t9',
      expect.objectContaining({ baseVersion: 3 })
    )
    expect(vi.mocked(apiPut).mock.calls.every(([path]) => path.startsWith('/api/manage/'))).toBe(true)
    expect(apiRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('navigation', { name: 'Admin' })).toBeTruthy()
    expect(onSignOut).not.toHaveBeenCalled()
  })

  it('stays with a prompt when the save fails, and Leave anyway exits without signing out', async () => {
    vi.mocked(apiPut).mockResolvedValue({ kind: 'error', status: 500, error: 'boom' } as never)
    await openEditor(staleStops)
    await dirtyTrip()
    await click('Done')
    expect(screen.getByRole('button', { name: 'Retry save' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Admin' })).toBeNull()
    await click('Leave anyway')
    await tick(0)
    expect(screen.getByRole('navigation', { name: 'Admin' })).toBeTruthy()
    expect(onSignOut).not.toHaveBeenCalled()
  })

  it('shows a notice and returns to the Trips list when the owner deletes the open trip', async () => {
    await openEditor()
    vi.mocked(apiGet).mockImplementation(async (path: string) =>
      path === '/api/manage/users'
        ? ok({ users: [owner] })
        : ok({ owner, trips: [], deletedTrips: [], currentTripId: null })
    )
    await tick(AUTO_SYNC_MIN_INTERVAL_MS)
    await act(async () => {
      fireEvent.focus(window)
    })
    await tick(0)
    expect(screen.getByRole('alert').textContent).toContain('deleted the trip you were editing')
    expect(screen.getByRole('heading', { name: 'Trips' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull()
    await click('Users')
    expect(screen.queryByText(/deleted the trip you were editing/)).toBeNull()
  })

  it('shows an unreadable notice, not a deleted one, and stays open', async () => {
    vi.mocked(apiPut).mockResolvedValue({ kind: 'validation-failure', status: 409 } as never)
    await openEditor(staleStops)
    const unreadableTrips = [{ id: 't9', name: 'Their trip' }]
    vi.mocked(apiGet).mockImplementation(async (path: string) =>
      path === '/api/manage/users'
        ? ok({ users: [owner] })
        : ok({ owner, trips: [], deletedTrips: [], currentTripId: null, unreadableTrips })
    )
    await dirtyTrip()
    await tick(SAVE_DEBOUNCE_MS + 100)
    await tick(0)
    expect(screen.getByRole('alert').textContent).toBe(
      "The stored copy of this trip can't be read, so changes to it can't be saved. Your edits stay on screen until you exit."
    )
    expect(screen.queryByText(/deleted the trip/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy()
    await dirtyTrip()
    await click('Done')
    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('navigation', { name: 'Admin' })).toBeTruthy()
  })

  it('saves another trip\'s unsaved edits before leaving a deleted trip', async () => {
    let down = true
    const saved: string[] = []
    vi.mocked(apiPut).mockImplementation(async (path: string) => {
      if (path.endsWith('/t9')) return { kind: 'validation-failure', status: 409 } as never
      if (down) return { kind: 'error', status: 500, error: 'boom' } as never
      saved.push(path)
      return ok({ version: 2 })
    })
    await openEditor([], [{ trip: { ...trip, id: 't8', name: 'Other' }, version: 1 }])
    const planner = vi
      .mocked(useTripsPersistence)
      .mock.results.map((r) => r.value as ReturnType<typeof useTripsPersistence>)
      .findLast((value) => value.tripsState.currentTripId === 't9')!
    // The admin UI only edits the open trip, so dirty both through the hook.
    act(() =>
      planner.setTripsState((prev) => ({
        ...prev,
        trips: prev.trips.map((t) => ({ ...t, name: `${t.name}!` })),
      }))
    )
    await tick(SAVE_DEBOUNCE_MS + 100)
    await tick(0)
    expect(screen.queryByText(/deleted the trip you were editing/)).toBeNull()
    down = false
    await tick(RETRY_MAX_MS)
    expect(saved).toEqual(['/api/manage/users/u2/trips/t8'])
    expect(screen.getByRole('alert').textContent).toContain('deleted the trip you were editing')
  })

  it('does not leave a deleted trip on a failed save, even before it is reported unsaved', async () => {
    let down = true
    let unreported = true
    vi.mocked(apiPut).mockImplementation(async (path: string) => {
      if (path.endsWith('/t9')) return { kind: 'validation-failure', status: 409 } as never
      return down ? ({ kind: 'error', status: 500, error: 'boom' } as never) : ok({ version: 2 })
    })
    const actual = await vi.importActual<typeof import('../trip/useTripsPersistence')>(
      '../trip/useTripsPersistence'
    )
    // Holds `hasUnsaved` at its not-yet-updated value, leaving the flush outcome as the only guard.
    vi.mocked(useTripsPersistence).mockImplementation((args) => {
      const value = actual.useTripsPersistence(args)
      return unreported ? { ...value, hasUnsaved: false } : value
    })
    await openEditor([], [{ trip: { ...trip, id: 't8', name: 'Other' }, version: 1 }])
    const planner = vi
      .mocked(useTripsPersistence)
      .mock.results.map((r) => r.value as ReturnType<typeof useTripsPersistence>)
      .findLast((value) => value.tripsState.currentTripId === 't9')!
    act(() =>
      planner.setTripsState((prev) => ({
        ...prev,
        trips: prev.trips.map((t) => ({ ...t, name: `${t.name}!` })),
      }))
    )
    await tick(SAVE_DEBOUNCE_MS + 100)
    await tick(0)
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy()
    expect(screen.queryByText(/deleted the trip you were editing/)).toBeNull()

    // Re-render so the planner sees the real value before the retry succeeds.
    unreported = false
    act(() => planner.setTripsState((prev) => ({ ...prev })))
    down = false
    await tick(RETRY_MAX_MS)
    expect(screen.getByRole('alert').textContent).toContain('deleted the trip you were editing')
  })

  it('removes the unreadable notice when the mark clears and shows it again when re-marked', async () => {
    const actual = await vi.importActual<typeof import('../trip/useTripsPersistence')>(
      '../trip/useTripsPersistence'
    )
    let marked = true
    vi.mocked(useTripsPersistence).mockImplementation((args) => ({
      ...actual.useTripsPersistence(args),
      focusedTripUnreadable: marked,
    }))
    await openEditor()
    const planner = () =>
      vi
        .mocked(useTripsPersistence)
        .mock.results.map((r) => r.value as ReturnType<typeof useTripsPersistence>)
        .findLast((value) => value.tripsState.currentTripId === 't9')!
    const rerender = () => act(() => planner().setTripsState((prev) => ({ ...prev })))
    expect(screen.getByText(/stored copy of this trip can't be read/)).toBeTruthy()
    marked = false
    rerender()
    expect(screen.queryByText(/stored copy of this trip can't be read/)).toBeNull()
    marked = true
    rerender()
    expect(screen.getByText(/stored copy of this trip can't be read/)).toBeTruthy()
  })
})

describe('planner while Admin is open', () => {
  const renderPlanner = (stops: object[] = []) => {
    vi.mocked(apiGet).mockImplementation(async (path: string) =>
      path === '/api/manage/users'
        ? ok({ users: [owner] })
        : ({ kind: 'error', status: 404, error: 'none' } as never)
    )
    const own = { ...trip, id: 'own', stops } as never
    render(
      <VehicleSettingsProvider>
        <Planner
          initialState={{ trips: [own], currentTripId: 'own' }}
          initialVersions={{ own: 1 }}
          savedSelection="own"
          notice=""
          isAdmin
          userEmail="admin@x.test"
          onSessionExpired={vi.fn()}
          onSignOut={onSignOut}
        />
      </VehicleSettingsProvider>
    )
  }

  it('hides the planner and keeps its state across the round trip', async () => {
    renderPlanner()
    await click('Add stop')
    fireEvent.change(screen.getByLabelText(/^Address/), { target: { value: 'Moab' } })
    const address = screen.getByLabelText<HTMLInputElement>(/^Address/)
    await click('Admin')
    expect(address).not.toBeVisible()
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
    await click('Back to planner')
    expect(screen.getByLabelText<HTMLInputElement>(/^Address/).value).toBe('Moab')
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy()
  })

  it('shows the save error banner above the Admin view', async () => {
    vi.mocked(apiPut).mockResolvedValue({ kind: 'error', status: 500, error: 'boom' } as never)
    renderPlanner(staleStops)
    await dirtyTrip()
    await tick(SAVE_DEBOUNCE_MS + 100)
    await click('Admin')
    // Role queries skip the hidden planner's copy, so this is the one above Admin.
    const statuses = screen.getAllByRole('status').map((el) => el.textContent)
    expect(statuses).toContain('Could not save yet, retrying…')
    expect(screen.getByRole('heading', { name: 'Admin' })).toBeTruthy()
  })
})
