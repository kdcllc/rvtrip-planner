// @vitest-environment jsdom
// Backlog-sweep regressions through the whole app: the real TripForm, stop drawer, header,
// persistence, auth and storage layers. Only the transport, map and lookup services are stubbed.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ fetch: vi.fn() }))

vi.mock('../services/network/request', () => ({ fetchWithBackoff: h.fetch }))
vi.mock('../components/common/ThemeToggle', () => ({ ThemeToggle: () => null }))
vi.mock('../features/map/TripMap', () => ({ TripMap: () => <div data-testid="trip-map" /> }))
vi.mock('../features/trip/TripSelector', () => ({ TripSelector: () => null }))
vi.mock('../features/trip/VehicleSettingsModal', () => ({ VehicleSettingsModal: () => null }))
vi.mock('../components/common/FloatingActionButtons', () => ({ FloatingActionButtons: () => null }))
vi.mock('../hooks/useVehicleSettings', () => {
  const garage = {
    vehicles: [{ id: 'v1', name: '', fuelType: 'gasoline', mpg: 10, tankGallons: null }],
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
vi.mock('../services/gas/fuelPriceClient', () => ({
  loadFuelPrices: vi.fn().mockResolvedValue({ kind: 'error', status: 0, error: 'mocked' }),
}))
vi.mock('../hooks/useRoutesEnabled', () => ({ useRoutesEnabled: () => [false] }))
vi.mock('../services/print/printTripPdf', () => ({ downloadTripPdf: vi.fn() }))
vi.mock('../services/gas/gasPriceService', () => ({
  gasPriceService: { getPriceForState: vi.fn(() => new Promise(() => {})) },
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

const stop = {
  id: 's1',
  label: 'Moab',
  address: 'Moab, UT, USA',
  startDate: '',
  endDate: '',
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

let saveStatus = 200

const callsTo = (path: string, method: string) =>
  h.fetch.mock.calls.filter(
    (c) => c[0] === path && (c[1] as RequestInit | undefined)?.method === method,
  )

beforeEach(() => {
  saveStatus = 200
  h.fetch.mockReset()
  h.fetch.mockImplementation(async (path: string) => {
    if (path === '/api/ping') return respond(200, { ok: true })
    if (path === '/api/me') {
      return respond(200, { user: { id: 'u1', email: 'u@example.com', isAdmin: false } })
    }
    if (path === '/api/trips') {
      return respond(200, { trips: [{ trip, version: 1 }], currentTripId: 't1' })
    }
    if (path === '/api/trips/t1') {
      return saveStatus === 200
        ? respond(200, { version: 2 })
        : respond(saveStatus, { error: 'Save failed' })
    }
    if (path === '/api/logout') return respond(200, { ok: true })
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

const openStop = async () => {
  const user = userEvent.setup()
  render(
    <AuthProvider>
      <App />
    </AuthProvider>,
  )
  await user.click(await screen.findByRole('button', { name: 'Edit stop' }))
  const drawer = screen.getByRole('dialog')
  return { user, drawer }
}

describe('backlog-sweep regressions', () => {
  it('Delete then Cancel keeps the stop; Confirm delete removes it', async () => {
    const { user, drawer } = await openStop()

    await user.click(within(drawer).getByRole('button', { name: 'Delete stop' }))
    const prompt = within(drawer).getByRole('button', { name: 'Confirm delete' }).parentElement!
    await user.click(within(prompt).getByRole('button', { name: 'Cancel' }))
    expect(within(drawer).queryByRole('button', { name: 'Confirm delete' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit stop' })).toBeInTheDocument()

    await user.click(within(drawer).getByRole('button', { name: 'Delete stop' }))
    await user.click(within(drawer).getByRole('button', { name: 'Confirm delete' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit stop' })).not.toBeInTheDocument()
    expect(screen.getByText(/No stops yet/)).toBeInTheDocument()
  })

  it('Escape after a change asks to discard, and Keep editing keeps the value', async () => {
    const { user, drawer } = await openStop()
    const address = within(drawer).getByLabelText(/^Address/)
    await user.type(address, ' North')

    await user.keyboard('{Escape}')
    expect(within(drawer).getByText('Discard changes?')).toBeInTheDocument()
    await user.click(within(drawer).getByRole('button', { name: 'Keep editing' }))

    expect(within(drawer).queryByText('Discard changes?')).not.toBeInTheDocument()
    expect(within(drawer).getByLabelText(/^Address/)).toHaveValue('Moab, UT, USA North')
  })

  it('shows 0, not an empty field, for costs of zero, and keeps a Nightly cost of 0 on edit', async () => {
    const { user, drawer } = await openStop()
    const labels = ['Nightly cost', 'Actual gas cost', 'Actual food cost', 'Actual misc cost']
    for (const label of labels) {
      expect(within(drawer).getByLabelText(label)).toHaveValue(0)
    }

    await user.type(within(drawer).getByLabelText(/^Address/), ' North')
    await user.click(within(drawer).getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(callsTo('/api/trips/t1', 'PUT').length).toBeGreaterThan(0), {
      timeout: 5000,
    })
    const body = String((callsTo('/api/trips/t1', 'PUT').at(-1)![1] as RequestInit).body)
    expect(body).toContain('Moab, UT, USA North')
    expect(body).toContain('"nightlyCost":0')
  })

  it('after a failed save, Sign out prompts first and Sign out anyway signs out', async () => {
    saveStatus = 400
    const { user, drawer } = await openStop()
    await user.type(within(drawer).getByLabelText(/^Address/), ' North')
    await user.click(within(drawer).getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(callsTo('/api/trips/t1', 'PUT').length).toBeGreaterThan(0), {
      timeout: 5000,
    })

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    const anyway = await screen.findByRole('button', { name: 'Sign out anyway' })
    expect(callsTo('/api/logout', 'POST')).toHaveLength(0)

    await user.click(anyway)
    await waitFor(() => expect(callsTo('/api/logout', 'POST')).toHaveLength(1))
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeInTheDocument()
  })
})
