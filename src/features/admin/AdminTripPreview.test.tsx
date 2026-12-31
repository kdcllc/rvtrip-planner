import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Trip } from '../../domain/trip/types'
import { AdminTripPreview } from './AdminTripPreview'

const trip = {
  id: 't1',
  name: 'Moab Loop',
  stops: [
    { id: 's1', label: 'Home', address: 'Denver, CO', startDate: '2026-05-01', endDate: '2026-05-01' },
    {
      id: 's2',
      label: 'Moab',
      address: 'Moab, UT',
      startDate: '2026-05-02',
      endDate: '2026-05-04',
      checkInTime: '14:00',
      nightlyCost: 40,
      distanceFromPreviousMeters: 160934.4,
      actualGasCost: 25,
    },
  ],
} as unknown as Trip

describe('AdminTripPreview', () => {
  it('shows stops in order with details and totals, with no controls', () => {
    const { container } = render(<AdminTripPreview trip={trip} />)
    const items = screen.getAllByRole('listitem').map((item) => item.textContent)
    expect(items[0]).toContain('Home')
    expect(items[1]).toContain('Moab, UT')
    expect(items[1]).toContain('Check-in 2:00 PM')
    expect(items[1]).toContain('Nights: 2')
    expect(items[1]).toContain('From previous: 100.0 mi')
    expect(items[1]).toContain('Lodging $80.00')
    expect(container.querySelector('dl')?.textContent).toContain('Actual expenses$25.00')
    expect(container.querySelector('input, select, textarea, button')).toBeNull()
  })
})
