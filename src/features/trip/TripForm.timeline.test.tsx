// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TripStop } from '../../domain/trip/types'

vi.mock('../../services/geocoding/geocodingService', () => ({
  geocodeAddress: vi.fn(),
}))
vi.mock('../../services/geocoding/autocompleteService', () => ({
  fetchAutocompleteSuggestions: vi.fn(async () => ({ suggestions: [] })),
}))
vi.mock('../../services/campsiteSearch', () => ({
  openExternalLink: vi.fn(),
  extractStateFromAddress: vi.fn(() => null),
}))

import { TripForm } from './TripForm'

const makeStop = (
  id: string,
  label: string,
  startDate: string,
  endDate: string
): TripStop => ({
  id,
  label,
  address: `${label} address`,
  startDate,
  endDate,
  location: { lat: 38.5, lng: -109.5 },
})

const stopA = makeStop('a', 'Alpha Camp', '2026-06-01', '2026-06-05')
const stopB = makeStop('b', 'Bravo Park', '2026-06-05', '2026-06-07')
const stops = [stopA, stopB]

const rowName = (stop: TripStop) => new RegExp(`nights? ?${stop.label}`)

const mountForm = (list: TripStop[] = stops) =>
  render(
    <TripForm
      stops={list}
      onAddStop={vi.fn()}
      onRemoveStop={vi.fn()}
      onUpdateStop={vi.fn()}
      onReorderStop={vi.fn()}
      selectedStopIds={new Set()}
      onToggleStopSelection={vi.fn()}
      onSelectAllStops={vi.fn()}
      onClearStopSelection={vi.fn()}
    />
  )

const renderForm = () => {
  const onSelectStop = vi.fn()
  const onCurrentStopChange = vi.fn()
  render(
    <TripForm
      stops={stops}
      onAddStop={vi.fn()}
      onRemoveStop={vi.fn()}
      onUpdateStop={vi.fn()}
      onReorderStop={vi.fn()}
      selectedStopIds={new Set()}
      onToggleStopSelection={vi.fn()}
      onSelectAllStops={vi.fn()}
      onClearStopSelection={vi.fn()}
      onCurrentStopChange={onCurrentStopChange}
      onSelectStop={onSelectStop}
    />
  )
  return { onSelectStop, onCurrentStopChange }
}

let scrollIntoView: ReturnType<typeof vi.fn>
let originalScrollIntoView: typeof Element.prototype.scrollIntoView | undefined

beforeEach(() => {
  originalScrollIntoView = Element.prototype.scrollIntoView
  scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView as unknown as typeof Element.prototype.scrollIntoView
})

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  if (originalScrollIntoView) {
    Element.prototype.scrollIntoView = originalScrollIntoView
  } else {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
  }
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('TripForm Stays section', () => {
  it('is open by default and remembers a collapse across remounts', () => {
    const first = mountForm()
    const toggle = screen.getByRole('button', { name: 'Stays' })
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const heading = screen.getByRole('heading', { name: /^Stays · 6 nights/ })
    expect(
      document.getElementById(toggle.getAttribute('aria-controls') ?? '')?.contains(heading)
    ).toBe(true)

    fireEvent.click(toggle)
    first.unmount()
    mountForm()
    expect(screen.getByRole('button', { name: 'Stays' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('heading', { name: /^Stays ·/ })).toBeNull()
  })

  it('T12 clicking a stay row selects the stop, reports it as current and never calls scrollIntoView', () => {
    const { onSelectStop, onCurrentStopChange } = renderForm()
    fireEvent.click(screen.getByRole('button', { name: rowName(stopB) }))
    expect(onSelectStop).toHaveBeenCalledTimes(1)
    expect(onSelectStop).toHaveBeenCalledWith('b')
    expect(onCurrentStopChange).toHaveBeenLastCalledWith('b')
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('scrolls the sidebar that contains the list to the clicked stop', () => {
    const sidebar = document.body.appendChild(document.createElement('div'))
    sidebar.style.overflowY = 'auto'
    Object.defineProperty(sidebar, 'scrollHeight', { value: 900 })
    Object.defineProperty(sidebar, 'clientHeight', { value: 300 })
    const scrollTo = vi.fn()
    sidebar.scrollTo = scrollTo
    sidebar.scrollTop = 40
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const top = this.getAttribute('data-stop-id') === 'b' ? 500 : 100
        return { top } as DOMRect
      }
    )
    const { unmount } = render(
      <TripForm
        stops={stops}
        onAddStop={vi.fn()}
        onRemoveStop={vi.fn()}
        onUpdateStop={vi.fn()}
        onReorderStop={vi.fn()}
        selectedStopIds={new Set()}
        onToggleStopSelection={vi.fn()}
        onSelectAllStops={vi.fn()}
        onClearStopSelection={vi.fn()}
      />,
      { container: sidebar }
    )
    fireEvent.click(screen.getByRole('button', { name: rowName(stopB) }))

    expect(scrollTo).toHaveBeenCalledWith({ top: 440, behavior: 'smooth' })
    expect(scrollIntoView).not.toHaveBeenCalled()
    unmount()
    sidebar.remove()
  })

  it('shows the add-dates hint only when no stop has both dates', () => {
    const hint = 'Add dates to your stops to see where you stay.'
    mountForm([makeStop('u', 'Undated', '', '')])
    expect(screen.queryByText(hint)).not.toBeNull()
    cleanup()
    mountForm()
    expect(screen.queryByText(hint)).toBeNull()
  })
})
