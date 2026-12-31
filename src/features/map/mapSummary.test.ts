import { describe, expect, it } from 'vitest'
import type { TripStop } from '../../domain/trip/types'
import { mapSummary } from './mapSummary'

const stop = (label: string, located = true): TripStop =>
  ({
    id: label,
    label,
    location: located ? { lat: 1, lng: 2 } : undefined,
  }) as TripStop

describe('mapSummary', () => {
  it('says there are no stops', () => {
    expect(mapSummary([])).toBe('No stops yet.')
  })

  it('names the single stop', () => {
    expect(mapSummary([stop('Denver, CO')])).toBe('Map of 1 stop: Denver, CO.')
  })

  it('counts stops and names the first and last', () => {
    expect(mapSummary([stop('Denver, CO'), stop('Moab, UT'), stop('Zion, UT')])).toBe(
      'Map of 3 stops from Denver, CO to Zion, UT.',
    )
  })

  it('counts only stops that have a map location', () => {
    expect(mapSummary([stop('Denver, CO'), stop('Draft', false)])).toBe(
      'Map of 1 stop: Denver, CO.',
    )
  })
})
