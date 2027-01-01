// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TripStop } from '../../domain/trip/types'
import { CampgroundSearchProvider } from '../../hooks/CampgroundSearchProvider'
import { useCampgroundSearch } from '../../hooks/useCampgroundSearch'
import { fetchFederalCampgrounds } from '../../services/campsites/campgroundsApiClient'
import { fetchOsmCampgrounds } from '../../services/campsites/overpassClient'
import { TripForm } from './TripForm'
import { useStopFocus } from './useStopFocus'

vi.mock('../../services/geocoding/geocodingService', () => ({ geocodeAddress: vi.fn() }))
vi.mock('../../services/geocoding/autocompleteService', () => ({
  fetchAutocompleteSuggestions: vi.fn(async () => ({ suggestions: [] })),
}))
vi.mock('../../services/campsiteSearch', () => ({
  openExternalLink: vi.fn(),
  extractStateFromAddress: vi.fn(() => null),
}))
vi.mock('../../services/campsites/campgroundsApiClient', () => ({ fetchFederalCampgrounds: vi.fn() }))
vi.mock('../../services/campsites/overpassClient', () => ({ fetchOsmCampgrounds: vi.fn() }))

const stop = (id: string, extra: Partial<TripStop> = {}): TripStop => ({
  id,
  label: `Stop ${id}`,
  address: `${id} Road`,
  startDate: '2027-03-01',
  endDate: '2027-03-03',
  location: { lat: 38.5, lng: -109.5 },
  ...extra,
})
const stops = [stop('a'), stop('b', { location: undefined })]

function Status() {
  const { status, campgrounds } = useCampgroundSearch()
  return <output>{`${status}:${campgrounds.length}`}</output>
}

function Harness({ list, enabled }: { list: TripStop[]; enabled: boolean }) {
  const { tripFormRef, handleStopDoubleClick } = useStopFocus(null, list)
  return (
    <>
      <button type="button" onClick={() => handleStopDoubleClick('a')}>
        double-click pin
      </button>
      <Status />
      <TripForm
        ref={tripFormRef}
        stops={list}
        onAddStop={vi.fn()}
        onRemoveStop={vi.fn()}
        onUpdateStop={vi.fn()}
        onReorderStop={vi.fn()}
        selectedStopIds={new Set()}
        onToggleStopSelection={vi.fn()}
        onSelectAllStops={vi.fn()}
        onClearStopSelection={vi.fn()}
        enableCampgroundSearch={enabled}
      />
    </>
  )
}

const ui = (list = stops, enabled = true) => (
  <CampgroundSearchProvider tripId="t">
    <Harness list={list} enabled={enabled} />
  </CampgroundSearchProvider>
)

const findButton = () => screen.queryByRole('button', { name: 'Find campgrounds near Stop a' })
const panel = () => screen.queryByRole('heading', { name: 'Campgrounds near Stop a' })
const status = () => document.querySelector('output')!.textContent
const list = () => document.querySelector<HTMLElement>('.stop-list')!
const openPanel = async () => {
  await act(async () => {
    fireEvent.click(findButton()!)
  })
}

let scrollIntoView: ReturnType<typeof vi.fn>
const originalScrollIntoView = Element.prototype.scrollIntoView

beforeEach(() => {
  scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView as never
  vi.mocked(fetchOsmCampgrounds)
    .mockReset()
    .mockResolvedValue([
      { id: 'osm:node/1', name: 'Site', lat: 38.5, lng: -109.5, source: 'osm', sources: ['osm'] },
    ])
  vi.mocked(fetchFederalCampgrounds).mockReset().mockResolvedValue({ campgrounds: [], federal: 'ok' })
})
afterEach(() => {
  cleanup()
  window.localStorage.clear()
  Element.prototype.scrollIntoView = originalScrollIntoView
})

describe('TripForm campgrounds panel', () => {
  it('offers the button only on stops with a location, and replaces the itinerary', async () => {
    render(ui())
    expect(screen.getAllByRole('button', { name: /^Find campgrounds near/ })).toHaveLength(1)
    await openPanel()
    expect(panel()).toBeInTheDocument()
    expect(list()).not.toBeVisible()
    expect(fetchOsmCampgrounds).toHaveBeenCalledTimes(1)
    expect(fetchFederalCampgrounds).toHaveBeenCalledTimes(1)
    expect(status()).toBe('done:1')
  })

  it('shows no button when campground search is not enabled', () => {
    render(ui(stops, false))
    expect(screen.queryByRole('button', { name: /campgrounds near/i })).not.toBeInTheDocument()
  })

  it('Back restores the itinerary, clears results and refocuses the button', async () => {
    render(ui())
    await openPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(panel()).not.toBeInTheDocument()
    expect(list()).toBeVisible()
    expect(status()).toBe('idle:0')
    expect(findButton()).toHaveFocus()
  })

  it('closes, clears and scrolls to the row on a stop double-click', async () => {
    render(ui())
    await openPanel()
    scrollIntoView.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'double-click pin' }))
    expect(panel()).not.toBeInTheDocument()
    expect(status()).toBe('idle:0')
    await vi.waitFor(() =>
      expect(scrollIntoView.mock.contexts).toContain(document.querySelector('.stop-item[data-stop-id="a"]')),
    )
  })

  it('closes and clears when the searched stop is removed', async () => {
    const view = render(ui())
    await openPanel()
    view.rerender(ui([stops[1]]))
    expect(panel()).not.toBeInTheDocument()
    expect(status()).toBe('idle:0')
  })
})
