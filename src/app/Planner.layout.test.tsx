import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VehicleSettingsProvider } from '../hooks/VehicleSettingsProvider'
import { MEDIA } from '../config/layout'
import { Planner } from './Planner'

type MapProps = {
  padding?: { bottom: number }
  onStopDoubleClick?: (stopId: string) => void
}
const map = vi.hoisted(() => ({ renders: [] as unknown[] }))

vi.mock('../services/auth/apiClient', () => {
  const offline = vi.fn(async () => ({ kind: 'error', status: 404, error: 'mocked' }))
  return { apiGet: offline, apiPost: offline, apiPut: offline, apiDelete: offline, apiRequest: offline }
})
vi.mock('../features/map/TripMap', () => ({
  TripMap: (props: object) => {
    map.renders.push(props)
    return <div role="region" aria-label="Trip map" />
  },
}))
vi.mock('../components/common/ThemeToggle', () => ({ ThemeToggle: () => null }))
vi.mock('../hooks/useVehicleProfileSync', () => ({ useVehicleProfileSync: () => {} }))
vi.mock('../services/geocoding/autocompleteService', () => ({
  fetchAutocompleteSuggestions: vi.fn(async () => ({ suggestions: [] })),
}))
vi.mock('../services/geocoding/geocodingService', () => ({ geocodeAddress: vi.fn() }))
vi.mock('../services/maps/openSourceRouting', () => ({
  createOpenSourceRoutingProvider: vi.fn(() => ({ id: 'fake' })),
}))
vi.mock('../services/maps/routesService', () => ({
  setRoutingProvider: vi.fn(),
  computeRoute: vi.fn(),
}))
vi.mock('../services/gas/gasPriceService', () => ({
  gasPriceService: { getPriceForState: vi.fn(() => new Promise(() => {})) },
}))
vi.mock('../services/weather/weatherService', () => ({
  fetchStopForecast: vi.fn(() => new Promise(() => {})),
  makeForecastCacheKey: (stop: { id: string }) => stop.id,
}))

// A matchMedia whose mobile query can be flipped to cross the breakpoint.
let mobile = false
const listeners = new Set<() => void>()
const setMobile = (next: boolean) =>
  act(() => {
    mobile = next
    listeners.forEach((listener) => listener())
  })

beforeEach(() => {
  mobile = false
  listeners.clear()
  map.renders.length = 0
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return (query === MEDIA.mobile || query === MEDIA.sheet) && mobile
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const stop = {
  id: 'a',
  label: 'a',
  address: 'a street, Moab, UT',
  location: { lat: 38, lng: -109 },
  startDate: '2026-06-01',
  endDate: '2026-06-02',
  status: 'ready',
}
const trip = { id: 't1', name: 'T', stops: [stop], createdAt: '2026-01-01', updatedAt: '2026-01-01' }

const renderPlanner = () =>
  render(
    <VehicleSettingsProvider>
      <Planner
        initialState={{ trips: [trip as never], currentTripId: 't1' }}
        initialVersions={{ t1: 1 }}
        savedSelection="t1"
        notice=""
        isAdmin={false}
        userEmail="a@x.test"
        onSessionExpired={vi.fn()}
        onSignOut={vi.fn()}
      />
    </VehicleSettingsProvider>,
  )

const sheet = () => screen.getByRole('complementary', { name: 'Trip itinerary' })
const handle = () => screen.queryByRole('button', { name: 'Resize Trip itinerary panel' })
const lastMapProps = () => map.renders[map.renders.length - 1] as MapProps

describe('Planner layout', () => {
  it('desktop: itinerary sidebar without a resize handle beside the map', () => {
    renderPlanner()
    expect(sheet()).toHaveClass('bottom-sheet--sidebar')
    expect(handle()).toBeNull()
    expect(screen.getByRole('main')).toContainElement(screen.getByRole('region', { name: 'Trip map' }))
    // The sidebar holds summary, then the stops, then the version.
    const summary = within(sheet()).getByRole('button', { name: 'Trip details' })
    const heading = within(sheet()).getByRole('heading', { name: 'Trip stops' })
    const version = within(sheet()).getByTestId('app-version')
    expect(summary.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(heading.compareDocumentPosition(version) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Add stop' })).toHaveLength(1)
  })

  it('mobile: sheet at peek with Add stop before the summary, and padding from the first render', () => {
    mobile = true
    renderPlanner()
    expect(sheet()).toHaveClass('bottom-sheet--sheet', 'bottom-sheet--peek')
    expect(handle()).not.toBeNull()
    const add = within(sheet()).getByRole('button', { name: 'Add stop' })
    const summary = within(sheet()).getByRole('button', { name: 'Trip details' })
    expect(add.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(sheet()).getByText('Total Distance')).toBeInTheDocument()
    expect((map.renders[0] as MapProps).padding?.bottom).toBe(168)
  })

  it('mobile: the map bottom padding follows the sheet snap', () => {
    mobile = true
    renderPlanner()
    const bottom = () => lastMapProps().padding?.bottom
    expect(bottom()).toBe(168)
    fireEvent.click(handle()!)
    // jsdom innerHeight is 768: 60% of it, plus 16px pin clearance.
    expect(bottom()).toBeCloseTo(768 * 0.6 + 16)
    fireEvent.click(handle()!)
    expect(sheet()).toHaveClass('bottom-sheet--full')
    expect(bottom()).toBe(168)
    fireEvent.click(handle()!)
    expect(bottom()).toBe(168)
  })

  it('mobile: Add stop opens the drawer in the overlay container without moving the sheet', () => {
    mobile = true
    const { container } = renderPlanner()
    fireEvent.click(screen.getByRole('button', { name: 'Add stop' }))
    const overlays = container.querySelector<HTMLElement>('.planner-overlays')!
    expect(overlays).toContainElement(screen.getByLabelText(/^Address/))
    expect(sheet()).toHaveClass('bottom-sheet--peek')
  })

  it('has no floating action buttons and keeps trip actions in the overflow menu', () => {
    const { container } = renderPlanner()
    expect(container.querySelector('.floating-action-buttons, .fab')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Scroll to map' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    for (const name of ['Load trip', 'Save trip', 'Vehicle Settings']) {
      expect(screen.getByRole('menuitem', { name })).toBeInTheDocument()
    }
  })

  it('keeps the open drawer and its edits across the breakpoint', () => {
    renderPlanner()
    fireEvent.click(screen.getByRole('button', { name: 'Add stop' }))
    const address = screen.getByLabelText(/^Address/)
    fireEvent.change(address, { target: { value: 'Moab' } })
    const aside = sheet()
    for (const next of [true, false]) {
      setMobile(next)
      expect(screen.getByLabelText(/^Address/)).toBe(address)
      expect(address).toHaveValue('Moab')
      expect(sheet()).toBe(aside)
    }
  })

  it('mobile: double-clicking a map stop at peek raises the sheet to half, then scrolls', () => {
    vi.useFakeTimers()
    mobile = true
    // jsdom has no scrollIntoView; record the sheet state at the time of the scroll.
    const snapsAtScroll: boolean[] = []
    Element.prototype.scrollIntoView = () => {
      snapsAtScroll.push(sheet().classList.contains('bottom-sheet--half'))
    }
    renderPlanner()
    act(() => lastMapProps().onStopDoubleClick?.('a'))
    act(() => vi.runOnlyPendingTimers())
    expect(sheet()).toHaveClass('bottom-sheet--half')
    expect(snapsAtScroll.length).toBeGreaterThan(0)
    expect(snapsAtScroll.at(-1)).toBe(true)
    delete (Element.prototype as Partial<Element>).scrollIntoView
    vi.useRealTimers()
  })

  it.each(['Vehicle for this trip', 'Manage vehicles', 'Trip details'])(
    'mobile: focusing "%s" at peek raises the sheet to half',
    (name) => {
      mobile = true
      renderPlanner()
      act(() => {
        const role = name === 'Vehicle for this trip' ? 'combobox' : 'button'
        screen.getByRole(role, { name }).focus()
      })
      expect(sheet()).toHaveClass('bottom-sheet--half')
    },
  )

  it('mobile: scrolls the focused control into view after the sheet is raised', () => {
    mobile = true
    // jsdom has no scrollIntoView; record the target and the sheet state at each call.
    const calls: [Element, boolean, unknown][] = []
    Element.prototype.scrollIntoView = function (this: Element, options) {
      calls.push([this, sheet().classList.contains('bottom-sheet--half'), options])
    }
    renderPlanner()
    const details = screen.getByRole('button', { name: 'Trip details' })
    act(() => details.focus())
    expect(calls.filter(([target]) => target === details)).toEqual([
      [details, true, { block: 'nearest' }],
    ])
    delete (Element.prototype as Partial<Element>).scrollIntoView
  })

  it('mobile: focusing Add stop leaves the sheet at peek', () => {
    mobile = true
    renderPlanner()
    act(() => screen.getByRole('button', { name: 'Add stop' }).focus())
    expect(sheet()).toHaveClass('bottom-sheet--peek')
  })
})
