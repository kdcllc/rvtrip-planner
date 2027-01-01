// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Campground } from '@contract/campground'
import type { TripStop } from '../../domain/trip/types'
import type { CampgroundSearchContextType } from '../../hooks/campgroundSearchContext'
import { useCampgroundSearch } from '../../hooks/useCampgroundSearch'
import { CampgroundPanel } from './CampgroundPanel'

vi.mock('../../hooks/useCampgroundSearch', () => ({ useCampgroundSearch: vi.fn() }))

const ncPark: Campground = {
  id: 'nc:fala',
  name: 'Falls Lake',
  lat: 36,
  lng: -78.7,
  source: 'state-park',
  sources: ['state-park'],
  state: 'NC',
  hookups: 'water-electric',
  bookingUrl: 'https://northcarolinastateparks.reserveamerica.com/x',
  bookingWindow: { monthsAhead: 6, maxNights: 14 },
  distanceMi: 12.34,
}
const federal: Campground = {
  id: 'ridb:5',
  name: 'Corps Bend',
  lat: 36,
  lng: -78.7,
  source: 'ridb',
  sources: ['ridb', 'osm'],
  rvMaxLengthFt: 40,
  hookups: 'full',
  distanceMi: 3,
}
const bare: Campground = {
  id: 'osm:node/1',
  name: 'Bare Site',
  lat: 36,
  lng: -78.7,
  source: 'osm',
  sources: ['osm'],
  distanceMi: 20,
}

const stop = {
  id: 's1',
  label: 'Moab',
  address: 'Moab, UT, USA',
  startDate: '2027-03-01',
  endDate: '2027-03-04',
  location: { lat: 36, lng: -78.7 },
}

const state = (extra: Partial<CampgroundSearchContextType> = {}): CampgroundSearchContextType => ({
  status: 'done',
  stopId: 's1',
  center: stop.location,
  radiusMi: 25,
  campgrounds: [ncPark, bare, federal],
  notices: [],
  selectedId: null,
  search: vi.fn(async () => {}),
  select: vi.fn(),
  clear: vi.fn(),
  ...extra,
})

const renderPanel = (
  extra: Partial<CampgroundSearchContextType> = {},
  stopPatch: Partial<TripStop> = {},
) => {
  const hook = state(extra)
  vi.mocked(useCampgroundSearch).mockReturnValue(hook)
  const onUpdateStop = vi.fn()
  const onClose = vi.fn()
  render(
    <CampgroundPanel stop={{ ...stop, ...stopPatch }} onUpdateStop={onUpdateStop} onClose={onClose} />,
  )
  return { hook, onUpdateStop, onClose }
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2027, 0, 1, 12))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('CampgroundPanel results', () => {
  it('renders rows nearest first with badges, RV length and hookups', () => {
    renderPanel()
    const rows = screen.getAllByRole('listitem')
    expect(rows.map((r) => r.getAttribute('data-campground-id'))).toEqual([
      'ridb:5',
      'nc:fala',
      'osm:node/1',
    ])
    const first = within(rows[0])
    for (const text of ['3.0 mi', 'Recreation.gov', 'OpenStreetMap', 'RVs up to 40 ft', 'Full hookups available']) {
      expect(first.getByText(text)).toBeInTheDocument()
    }
    expect(within(rows[1]).getByText('State park')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Water & electric')).toBeInTheDocument()
    expect(rows[2]).not.toHaveTextContent(/RVs up to|hookups|Electric/)
    expect(screen.getByText('3 campgrounds found')).toBeInTheDocument()
  })

  it('searches once at 25 mi on open, then with the chosen radius', () => {
    const { hook } = renderPanel()
    expect(hook.search).toHaveBeenCalledTimes(1)
    expect(hook.search).toHaveBeenLastCalledWith('s1', stop.location, 25)
    fireEvent.change(screen.getByLabelText('Radius'), { target: { value: '50' } })
    click('Search')
    expect(hook.search).toHaveBeenLastCalledWith('s1', stop.location, 50)
  })

  it('shows the empty state and each notice', () => {
    renderPanel({ campgrounds: [], notices: ['osm-unavailable', 'federal-unavailable'] })
    expect(screen.getByText('No campgrounds found within 25 mi.')).toBeInTheDocument()
    expect(screen.getByText('OpenStreetMap results are unavailable right now.')).toBeInTheDocument()
    expect(screen.getByText('Federal (Recreation.gov) results are unavailable.')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it("does not show another stop's results", () => {
    renderPanel({ stopId: 'other' })
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
  })

  it('pages at 30 rows', () => {
    const many = Array.from({ length: 31 }, (_, i) => ({ ...bare, id: `osm:node/${i}` }))
    renderPanel({ campgrounds: many })
    expect(screen.getAllByRole('listitem')).toHaveLength(30)
    click('Show more')
    expect(screen.getAllByRole('listitem')).toHaveLength(31)
  })

  it('selects a row and marks the selected one', () => {
    const { hook } = renderPanel({ selectedId: 'nc:fala' })
    expect(screen.getAllByRole('listitem')[1]).toHaveAttribute('aria-current', 'true')
    click(/^Corps Bend/)
    expect(hook.select).toHaveBeenCalledWith('ridb:5')
  })

  it('shows both attributions', () => {
    renderPanel()
    expect(screen.getByRole('link', { name: 'Recreation.gov' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'OpenStreetMap contributors' })).toBeInTheDocument()
  })

  it('closes on Back and Escape', () => {
    const { onClose } = renderPanel()
    click('Back')
    fireEvent.keyDown(screen.getByRole('heading', { name: 'Campgrounds near Moab' }), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('CampgroundPanel use this campground', () => {
  const source = { name: 'Recreation.gov', url: 'https://www.recreation.gov/camping/campgrounds/5' }

  it.each([
    ['the derived label', 'Moab'],
    ['an empty label', ''],
    ['the full address', 'Moab, UT, USA'],
  ])('sets source and title over %s', (_, label) => {
    const { onUpdateStop } = renderPanel({}, { label })
    click('Use this campground: Corps Bend')
    expect(onUpdateStop).toHaveBeenCalledWith('s1', { source, label: 'Corps Bend' })
    expect(screen.getByText('Stay set to Corps Bend')).toBeInTheDocument()
  })

  it('keeps a custom title', () => {
    const { onUpdateStop } = renderPanel({}, { label: 'Anniversary week' })
    click('Use this campground: Corps Bend')
    expect(onUpdateStop).toHaveBeenCalledWith('s1', { source })
    expect(onUpdateStop.mock.calls[0][1]).not.toHaveProperty('label')
  })
})

describe('CampgroundPanel check availability', () => {
  it('shows dates, booking note, night limit and a safe external link', () => {
    renderPanel({}, { startDate: '2027-08-01', endDate: '2027-08-04' })
    click('Check availability at Falls Lake')
    expect(screen.getByText(/Aug 1.*Aug 4/)).toBeInTheDocument()
    expect(
      screen.getByText(
        '3 nights. Bookings open 6 months ahead. Warning: your arrival date is not open yet',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Max 14 nights per stay')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Open booking site for Falls Lake' })
    expect(link).toHaveAttribute('href', ncPark.bookingUrl)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('copies the dates', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderPanel()
    click('Check availability at Falls Lake')
    await act(async () => click('Copy dates'))
    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/Mar 1.*Mar 4/))
    expect(screen.getByText('Dates copied')).toBeInTheDocument()
  })

  it('says when dates are not set and offers no copy', () => {
    renderPanel({}, { startDate: '', endDate: '' })
    click('Check availability at Falls Lake')
    expect(screen.getByText('Dates not set')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copy dates' })).not.toBeInTheDocument()
  })

  it('offers no availability check without a link', () => {
    renderPanel({ campgrounds: [bare] })
    expect(screen.queryByRole('button', { name: /Check availability/ })).not.toBeInTheDocument()
  })
})

describe('CampgroundPanel choosing again', () => {
  // Applies each update to the stop, as the planner does.
  const renderStateful = (label: string) => {
    vi.mocked(useCampgroundSearch).mockReturnValue(state())
    let current: typeof stop = { ...stop, label }
    const panel = () => (
      <CampgroundPanel stop={current} onUpdateStop={onUpdateStop} onClose={vi.fn()} />
    )
    const onUpdateStop = vi.fn((_: string, updates: Partial<TripStop>) => {
      current = { ...current, ...(updates as Partial<typeof stop>) }
    })
    const view = render(panel())
    const use = (name: string) => {
      click(`Use this campground: ${name}`)
      view.rerender(panel())
    }
    return { onUpdateStop, use }
  }
  const row = (name: string) =>
    screen.getByRole('button', { name: `Use this campground: ${name}` }).closest('li')!

  it('retitles a default-titled stop again on a second Use', () => {
    const { onUpdateStop, use } = renderStateful('Moab')
    use('Corps Bend')
    expect(onUpdateStop.mock.calls[0][1]).toHaveProperty('label', 'Corps Bend')
    use('Falls Lake')
    expect(onUpdateStop).toHaveBeenLastCalledWith(
      's1',
      expect.objectContaining({ label: 'Falls Lake' }),
    )
  })

  it('never retitles a custom-titled stop', () => {
    const { onUpdateStop, use } = renderStateful('Anniversary week')
    use('Corps Bend')
    expect(onUpdateStop).toHaveBeenCalledTimes(1)
    expect(onUpdateStop.mock.calls[0][1]).not.toHaveProperty('label')
  })

  it('marks the used row and keeps the heading the panel opened with', () => {
    const { use } = renderStateful('Moab')
    use('Corps Bend')
    const marker = within(row('Corps Bend')).getByText('Stay set')
    expect(marker.closest('[role="status"]')).toBeNull()
    expect(within(row('Falls Lake')).queryByText('Stay set')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Campgrounds near Moab' })).toBeInTheDocument()
  })
})
