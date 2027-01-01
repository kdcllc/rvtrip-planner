// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { TripStop } from '../../domain/trip/types'
import { StopCard } from './StopCard'
import { STARTING_POINT_LABEL } from './stopFormMapping'

const makeStop = (id: string, extra: Partial<TripStop> = {}): TripStop => ({
  id,
  label: `Stop ${id}`,
  address: `${id} Road, UT`,
  startDate: '2026-06-01',
  endDate: '2026-06-03',
  status: 'ready',
  ...extra,
})

const renderCard = (
  stops: TripStop[],
  index: number,
  props: Partial<React.ComponentProps<typeof StopCard>> = {},
) => {
  const handlers = {
    onToggleStopSelection: vi.fn(),
    onReorderStop: vi.fn(),
    openEditDrawer: vi.fn(),
    onPreviewStop: vi.fn(),
    onCurrentStopChange: vi.fn(),
    onSelectStop: vi.fn(),
  }
  const view = render(
    <ol>
      <StopCard
        stops={stops}
        index={index}
        isCurrent={false}
        isSelected={false}
        {...handlers}
        {...props}
      />
    </ol>,
  )
  return { ...view, ...handlers }
}

const button = (name: string) => screen.getByRole('button', { name })

describe('StopCard row', () => {
  it('shows number, dates, nights, weather, nightly cost and status', () => {
    const forecast = {
      days: [{ date: '2026-06-01', min: 50, max: 80, precipChance: 10 }],
    } as never
    renderCard([makeStop('a'), makeStop('b', { nightlyCost: 42 })], 1, { forecast })

    const row = screen.getByRole('listitem')
    expect(row).toHaveClass('stop-item')
    expect(row).toHaveAttribute('data-stop-id', 'b')
    expect(row.querySelector('.stop-marker')).toHaveTextContent('2')
    expect(screen.getByRole('heading', { name: 'Stop b' })).toBeInTheDocument()
    expect(screen.getByText('2 nights')).toBeInTheDocument()
    expect(screen.getByText('50–80°F')).toBeInTheDocument()
    expect(screen.getByText('$42.00/night')).toBeInTheDocument()
    expect(screen.getByText('Map ready')).toBeInTheDocument()
  })

  it('shows the weather error, "No address" and each geocode status', () => {
    renderCard([makeStop('a')], 0, { weatherError: 'Weather unavailable' })
    expect(screen.getByText('Weather unavailable')).toBeInTheDocument()

    for (const [status, text] of [
      ['geocoding', 'Locating address'],
      ['error', 'Could not locate'],
      ['idle', 'Waiting to map'],
    ] as const) {
      const { unmount } = renderCard([makeStop('x', { status, address: '' })], 0)
      expect(screen.getByText(text)).toBeInTheDocument()
      expect(screen.getByText('No address')).toBeInTheDocument()
      unmount()
    }
  })

  it('shows the drive distance between stops and omits it when unknown or first', () => {
    const leg = { distanceFromPreviousMeters: 160934.4 }
    const stops = [makeStop('a', leg), makeStop('b', leg), makeStop('c')]
    const first = renderCard(stops, 0)
    expect(screen.queryByText(/^Drive /)).not.toBeInTheDocument()
    first.unmount()
    const second = renderCard(stops, 1)
    expect(screen.getByText('Drive 100.0 mi')).toBeInTheDocument()
    second.unmount()
    renderCard(stops, 2)
    expect(screen.queryByText(/^Drive /)).not.toBeInTheDocument()
  })

  it('keeps every detail behind the Details disclosure', () => {
    renderCard(
      [
        makeStop('a', {
          checkInTime: '14:00',
          checkOutTime: '11:00',
          distanceFromPreviousMeters: 160934.4,
          estimatedFuelCost: 12.5,
          note: 'Level site',
          manualEntry: true,
          source: { name: 'KOA', url: 'https://example.com/x', siteType: 'Pull-through' },
        } as Partial<TripStop>),
      ],
      0,
      { weatherError: 'Forecast unavailable' },
    )
    const toggle = button('Details for Stop a')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('a Road, UT')).not.toBeInTheDocument()

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const panel = document.getElementById(toggle.getAttribute('aria-controls')!)!
    for (const text of [
      'a Road, UT',
      'Check-in: 2:00 PM • Check-out: 11:00 AM',
      '100.0 mi',
      '$12.50',
      'Level site',
      'KOA',
      'Manual',
      'Type: Pull-through',
    ]) {
      expect(panel).toHaveTextContent(text)
    }
    expect(button('Check T-Mobile coverage')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open in TruckMap' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View listing' })).toHaveAttribute(
      'href',
      'https://example.com/x',
    )
    expect(
      within(panel).getByRole('region', { name: 'Weather for Stop a' }),
    ).toHaveTextContent('Forecast unavailable')
  })
})

describe('StopCard controls', () => {
  it('disables moves at the ends and across the starting point', () => {
    const stops = [makeStop('s', { label: STARTING_POINT_LABEL }), makeStop('a'), makeStop('b')]
    for (const [index, up, down] of [
      [0, false, false],
      [1, false, true],
      [2, true, false],
    ] as const) {
      const { unmount } = renderCard(stops, index)
      expect(button('Move stop up').hasAttribute('disabled')).toBe(!up)
      expect(button('Move stop down').hasAttribute('disabled')).toBe(!down)
      unmount()
    }
  })

  it('marks the current stop with aria-current and labels the select checkbox', () => {
    const { onToggleStopSelection, openEditDrawer } = renderCard([makeStop('a')], 0, {
      isCurrent: true,
    })
    expect(screen.getByRole('listitem')).toHaveAttribute('aria-current', 'true')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Stop a' }))
    expect(onToggleStopSelection).toHaveBeenCalledWith('a')
    expect(openEditDrawer).not.toHaveBeenCalled()
  })

  it('previews on hover and focus, and selects on Edit but not on other controls', () => {
    const handlers = renderCard([makeStop('a')], 0)
    const card = screen.getByRole('article')
    fireEvent.pointerEnter(card)
    expect(handlers.onPreviewStop).toHaveBeenLastCalledWith('a')
    fireEvent.pointerLeave(card)
    expect(handlers.onPreviewStop).toHaveBeenLastCalledWith(null)
    fireEvent.focus(button('Edit stop'))
    expect(handlers.onPreviewStop).toHaveBeenLastCalledWith('a')
    fireEvent.blur(button('Edit stop'))
    expect(handlers.onPreviewStop).toHaveBeenLastCalledWith(null)

    fireEvent.click(button('Details for Stop a'))
    expect(handlers.openEditDrawer).not.toHaveBeenCalled()
    fireEvent.click(button('Edit stop'))
    expect(handlers.openEditDrawer).toHaveBeenCalledTimes(1)
    expect(handlers.onCurrentStopChange).toHaveBeenCalledWith('a')
    expect(handlers.onSelectStop).toHaveBeenCalledWith('a')
  })
})

describe('StopCard drive time', () => {
  const leg = (seconds?: number) =>
    renderCard(
      [
        makeStop('a'),
        makeStop('b', { distanceFromPreviousMeters: 228_527, durationFromPreviousSeconds: seconds }),
      ],
      1,
    )
  const open = () => fireEvent.click(screen.getByRole('button', { name: /details/i }))

  it('shows drive time in the leg line and the details', () => {
    const { container } = leg(9600)
    expect(container.querySelector('.stop-leg')).toHaveTextContent(/^Drive 142\.0 mi · 2 h 40 min$/)
    open()
    expect(screen.getByText('Drive time:').parentElement).toHaveTextContent('Drive time: 2 h 40 min')
  })

  it.each([undefined, 0])('shows distance only when the duration is %s', (seconds) => {
    const { container } = leg(seconds)
    expect(container.querySelector('.stop-leg')).toHaveTextContent(/^Drive 142\.0 mi$/)
    open()
    expect(screen.queryByText('Drive time:')).not.toBeInTheDocument()
  })
})

describe('StopCard campgrounds action', () => {
  const name = 'Find campgrounds near Stop a'
  const location = { lat: 1, lng: 2 }

  it('reports the stop id for a stop with a location', () => {
    const onFindCampgrounds = vi.fn()
    renderCard([makeStop('a', { location })], 0, { onFindCampgrounds })
    fireEvent.click(button(name))
    expect(onFindCampgrounds).toHaveBeenCalledWith('a')
  })

  it.each([
    ['the stop has no location', {}, vi.fn()],
    ['campground search is off', { location }, undefined],
  ])('is absent when %s', (_, extra, onFindCampgrounds) => {
    renderCard([makeStop('a', extra)], 0, { onFindCampgrounds })
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  })
})
