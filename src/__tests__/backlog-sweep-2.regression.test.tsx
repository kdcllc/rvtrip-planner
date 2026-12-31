// @vitest-environment jsdom
// Backlog-sweep-2 regressions (B4, B50, B36) through the whole app: the real planner, stop drawer,
// admin views, persistence, auth and storage layers. Only the transport, map and lookup services
// are stubbed.
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SAVE_DEBOUNCE_MS } from '../features/trip/plannerTiming'

const h = vi.hoisted(() => ({ fetch: vi.fn() }))

vi.mock('../services/network/request', () => ({ fetchWithBackoff: h.fetch }))
vi.mock('../components/common/ThemeToggle', () => ({ ThemeToggle: () => null }))
vi.mock('../features/map/TripMap', () => ({ TripMap: () => <div data-testid="trip-map" /> }))
vi.mock('../features/trip/TripSelector', () => ({ TripSelector: () => null }))
vi.mock('../features/trip/VehicleSettingsModal', () => ({ VehicleSettingsModal: () => null }))
vi.mock('../components/common/FloatingActionButtons', () => ({ FloatingActionButtons: () => null }))
vi.mock('../hooks/useVehicleSettings', () => {
  const garage = {
    vehicles: [
      { id: 'v1', name: '', fuelType: 'gasoline', mpg: 10, tankGallons: null },
      { id: 'admin-truck', name: 'Admin truck', fuelType: 'gasoline', mpg: 5, tankGallons: null },
    ],
    defaultVehicleId: 'v1',
  }
  return {
    useVehicleSettingsContext: () => ({
      garage,
      debouncedGarage: garage,
      debouncedMpg: 10,
      profile: { name: '', fuelType: 'gasoline', mpg: 10, tankGallons: null },
      debouncedProfile: { name: '', fuelType: 'gasoline', mpg: 10, tankGallons: null },
    }),
  }
})
vi.mock('../hooks/useVehicleProfileSync', () => ({ useVehicleProfileSync: () => undefined }))
// A slow weekly price: it arrives after the fallback price and after the save debounce.
vi.mock('../services/gas/fuelPriceClient', () => ({
  loadFuelPrices: vi.fn(
    () =>
      new Promise((resolve) =>
        setTimeout(
          () =>
            resolve({
              kind: 'success',
              data: { points: [], latest: { week: '2026-01-05', price: 5 } },
            }),
          1200, // later than the save debounce
        ),
      ),
  ),
}))
vi.mock('../hooks/useRoutesEnabled', () => ({ useRoutesEnabled: () => [false] }))
vi.mock('../services/print/printTripPdf', () => ({ downloadTripPdf: vi.fn() }))
vi.mock('../services/gas/gasPriceService', () => ({
  gasPriceService: {
    getPriceForState: vi.fn(async () => ({ state: 'UT', pricePerGallon: 4, source: 'test' })),
  },
}))
vi.mock('../services/geocoding/geocodingService', () => ({
  geocodeAddress: vi.fn(async (address: string) => ({ address, location: { lat: 38.5, lng: -109.5 } })),
}))
vi.mock('../services/geocoding/autocompleteService', () => ({
  fetchAutocompleteSuggestions: vi.fn().mockResolvedValue({ suggestions: [] }),
}))
vi.mock('../services/maps/openSourceRouting', () => ({ createOpenSourceRoutingProvider: () => ({}) }))
vi.mock('../services/maps/tripDistances', () => ({
  calculateTripDistances: vi.fn(async (stops: unknown) => stops),
}))
vi.mock('../services/weather/weatherService', () => ({
  makeForecastCacheKey: () => '',
  fetchStopForecast: vi.fn(),
}))

import App from '../app/App'
import { AuthProvider } from '../hooks/AuthProvider'

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// 100 miles at 10 mpg and the weekly $5 price: the stored cost is already correct.
const stop = {
  id: 's1',
  label: 'Moab',
  address: 'Moab, UT, USA',
  location: { lat: 38.5, lng: -109.5 },
  startDate: '2026-06-01',
  endDate: '2026-06-02',
  distanceFromPreviousMeters: 160934.4,
  estimatedFuelCost: 50,
  nightlyCost: 0,
  actualGasCost: 0,
  actualFoodCost: 0,
  actualMiscCost: 0,
}
const trip = {
  id: 't1',
  name: 'Utah',
  stops: [stop],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}
const owner = { id: 'u2', email: 'owner@x.test' }

let isAdmin = false

const writes = () =>
  h.fetch.mock.calls
    .map((c) => ({ path: c[0] as string, init: (c[1] ?? {}) as RequestInit }))
    .filter((c) => c.init.method === 'PUT' || c.init.method === 'POST')

beforeEach(() => {
  isAdmin = false
  h.fetch.mockReset()
  h.fetch.mockImplementation(async (path: string, init: RequestInit = {}) => {
    if (path === '/api/ping') return respond(200, { ok: true })
    if (path === '/api/me') {
      return respond(200, { user: { id: 'u1', email: 'u@example.com', isAdmin } })
    }
    if (path === '/api/trips') {
      return respond(200, { trips: isAdmin ? [] : [{ trip, version: 1 }], currentTripId: isAdmin ? null : 't1' })
    }
    if (path === '/api/manage/users') {
      return respond(200, {
        users: [
          {
            ...owner,
            status: 'active',
            createdAt: '2026-01-01T00:00:00.000Z',
            lastLoginAt: null,
            disabledAt: null,
            deletedAt: null,
            tripCount: 1,
            isProtected: false,
          },
        ],
      })
    }
    if (path === '/api/manage/users/u2/trips') {
      return respond(200, { owner, trips: [{ trip, version: 1 }], deletedTrips: [], unreadableTripIds: [] })
    }
    if (init.method === 'PUT') return respond(200, { version: 2 })
    return respond(404, { error: 'Not found' })
  })
  window.localStorage.clear()
  document.cookie = 'csrf_token=tok; path=/'
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.cookie = 'csrf_token=; Max-Age=0; path=/'
})

const renderApp = () => {
  const user = userEvent.setup()
  render(
    <AuthProvider>
      <App />
    </AuthProvider>,
  )
  return user
}

/** Waits past the price delay and save debounce, in short acts so React applies updates as they come. */
const settle = async () => {
  for (let waited = 0; waited < SAVE_DEBOUNCE_MS + 1700; waited += 100) {
    await act(() => new Promise<void>((r) => setTimeout(r, 100)))
  }
}

describe('backlog-sweep-2 regressions', () => {
  it('B4: the footer Cancel asks before discarding an unsaved edit', async () => {
    const user = renderApp()
    await user.click(await screen.findByRole('button', { name: 'Edit stop' }))
    const drawer = screen.getByRole('dialog')
    const address = within(drawer).getByLabelText(/^Address/)
    await user.type(address, ' North')

    await user.click(within(drawer).getByRole('button', { name: 'Cancel' }))

    expect(within(drawer).getByText('Discard changes?')).toBeInTheDocument()
    expect(address).toHaveValue('Moab, UT, USA North')
  })

  it('B50: loading a trip whose prices are unchanged saves nothing', async () => {
    renderApp()
    await screen.findByRole('button', { name: 'Edit stop' })
    await settle()

    expect(writes()).toEqual([])
  }, 20_000)

  it("B36: an admin editing an owner's trip never saves the admin's vehicle id", async () => {
    isAdmin = true
    const user = renderApp()
    await user.click(await screen.findByRole('button', { name: 'Admin' }))
    await user.click(screen.getByRole('button', { name: 'Users' }))
    await user.click(await screen.findByRole('button', { name: 'View trips' }))
    await user.click(await screen.findByRole('button', { name: 'Edit' }))

    const picker = await screen.findByLabelText('Vehicle for this trip')
    await user.selectOptions(picker, 'admin-truck')
    // A real edit, so that a save is certainly sent.
    await user.click(screen.getByRole('button', { name: 'Edit stop' }))
    const drawer = screen.getByRole('dialog')
    await user.type(within(drawer).getByLabelText(/^Address/), ' North')
    await user.click(within(drawer).getByRole('button', { name: /^Save/ }))
    await settle()

    const saves = writes().filter((c) => c.init.method === 'PUT')
    expect(saves.length).toBeGreaterThan(0)
    for (const save of saves) {
      expect(save.path).toBe('/api/manage/users/u2/trips/t1')
      expect(save.init.body as string).not.toContain('admin-truck')
      expect(JSON.parse(save.init.body as string).trip.vehicleId).toBeUndefined()
    }
  }, 20_000)
})
