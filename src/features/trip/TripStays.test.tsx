// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TripStop } from '../../domain/trip/types'
import { TripStays } from './TripStays'

const stop = (id: string, label: string, startDate: string, endDate: string): TripStop => ({
  id,
  label,
  address: `${label} address`,
  startDate,
  endDate,
})

const longName = 'A very long campground name that has to wrap onto several lines'
const stops = [
  stop('a', longName, '2026-09-26', '2026-09-30'),
  stop('b', 'Bravo', '2026-09-30', '2026-10-02'),
  stop('c', 'Charlie', '2026-10-03', '2026-10-03'),
  stop('d', 'Delta', '2026-10-02', '2026-10-04'),
  stop('u', 'Undated', '', ''),
]

afterEach(cleanup)

describe('TripStays', () => {
  it('renders header, dates, nights, gap, drive-through, overlap and undated rows', () => {
    const { container } = render(
      <TripStays stops={stops} currentStopId={null} onStopClick={vi.fn()} />
    )
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe(
      'Stays · 8 nights · 3 places'
    )
    const text = container.textContent
    expect(text).toContain('Sep 26 – 30')
    expect(text).toContain('Sep 30 – Oct 2')
    expect(text).toContain('Drive-through · Charlie · Oct 3')
    expect(text).toContain('Dates not set')
    expect(screen.getByText(longName).className).toBe('trip-stays-name')
    const bars = container.querySelectorAll<HTMLElement>('.trip-stays-bar')
    expect([...bars].map((bar) => [bar.style.width, bar.getAttribute('aria-hidden')])).toEqual([
      ['100%', 'true'],
      ['50%', 'true'],
      ['50%', 'true'],
    ])
    expect(container.querySelector('ol')).not.toBeNull()
  })

  it('labels gaps and overlaps in text', () => {
    const { container } = render(
      <TripStays
        stops={[
          stop('a', 'Alpha', '2026-06-01', '2026-06-03'),
          stop('b', 'Bravo', '2026-06-02', '2026-06-04'),
          stop('c', 'Charlie', '2026-06-05', '2026-06-06'),
        ]}
        currentStopId={null}
        onStopClick={vi.fn()}
      />
    )
    expect(container.querySelector('.trip-stays-gap')?.textContent).toBe(
      '⚠ 1 night not planned · Jun 4 – 5'
    )
    expect(screen.getByRole('button', { name: /Bravo/ }).textContent).toContain(
      'Overlaps previous stay'
    )
  })

  it('selects on click, marks the current stop and previews on hover and focus', () => {
    const onStopClick = vi.fn()
    const onStopPreview = vi.fn()
    render(
      <TripStays
        stops={stops}
        currentStopId="b"
        onStopClick={onStopClick}
        onStopPreview={onStopPreview}
      />
    )
    const row = screen.getByRole('button', { name: /Bravo/ })
    expect(row.getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('button', { name: /Delta/ }).getAttribute('aria-current')).toBeNull()
    fireEvent.click(row)
    expect(onStopClick).toHaveBeenCalledWith('b')
    fireEvent.mouseEnter(row)
    fireEvent.mouseLeave(row)
    fireEvent.focus(row)
    fireEvent.blur(row)
    expect(onStopPreview.mock.calls).toEqual([['b'], [null], ['b'], [null]])
  })
})
