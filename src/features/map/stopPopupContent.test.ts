// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { TripStop } from '../../domain/trip/types'
import { buildStopPopupContent } from './stopPopupContent'

const payload = '<img src=x onerror=alert(1)>'

const stop: TripStop = {
  id: 'stop-"1"',
  label: payload,
  address: `<b>${payload}</b>`,
  startDate: '',
  endDate: '',
  checkInTime: '15:00',
  note: `note ${payload}`,
  source: { name: 'Other', siteType: payload },
  distanceFromPreviousMeters: 1609.34,
  estimatedFuelCost: 12,
}

describe('buildStopPopupContent', () => {
  it('renders markup in stop text literally, injecting no elements', () => {
    const content = buildStopPopupContent(stop)
    expect(content.querySelector('img, b')).toBeNull()
    expect(content.querySelector('button')?.textContent).toBe(payload)
    expect(content.textContent).toContain(`<b>${payload}</b>`)
    expect(content.textContent).toContain(`note ${payload}`)
    expect(content.textContent).toContain(`Type: ${payload}`)
  })

  it('keeps the title button wired by stop id and the text order', () => {
    const content = buildStopPopupContent(stop)
    const button = content.querySelector('h3 > button')!
    expect(button.getAttribute('data-stop-nav-id')).toBe(stop.id)
    expect(Array.from(content.children, (child) => child.textContent)).toEqual([
      payload,
      'Click title to view in the itinerary',
      stop.address,
      'Dates not set',
      'Check-in: 15:00',
      '1.0 mi • $12.00',
      `OtherType: ${payload}`,
      stop.note,
    ])
  })

  it('shows date-only values as the same local calendar day', () => {
    const content = buildStopPopupContent({ ...stop, startDate: '2026-12-30', endDate: '2027-01-03' })
    expect(content.querySelector('p > strong')?.textContent).toBe(
      `${new Date(2026, 11, 30).toLocaleDateString()} – ${new Date(2027, 0, 3).toLocaleDateString()}`,
    )
  })
})
