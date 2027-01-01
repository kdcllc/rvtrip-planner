import { describe, expect, it } from 'vitest'
import { NC_STATE_PARKS, SC_STATE_PARKS, STATE_PARKS } from './stateParks'

describe('curated state parks', () => {
  it('has at least 20 SC and 17 NC parks with unique ids', () => {
    expect(SC_STATE_PARKS.length).toBeGreaterThanOrEqual(20)
    expect(NC_STATE_PARKS.length).toBeGreaterThanOrEqual(17)
    expect(new Set(STATE_PARKS.map((p) => p.id)).size).toBe(STATE_PARKS.length)
  })

  it.each(SC_STATE_PARKS.map((park) => [park.id, park] as const))(
    '%s has an SC booking URL and lies in SC',
    (id, park) => {
      expect(park.bookingUrl).toBe(`https://reserve.southcarolinaparks.com/${id.slice(3)}/camping`)
      expect(id).toMatch(/^sc:[a-z0-9-]+$/)
      expect(park.lat).toBeGreaterThanOrEqual(32.0)
      expect(park.lat).toBeLessThanOrEqual(35.3)
      expect(park.lng).toBeGreaterThanOrEqual(-83.4)
      expect(park.lng).toBeLessThanOrEqual(-78.5)
    },
  )

  it.each(NC_STATE_PARKS.map((park) => [park.id, park] as const))(
    '%s has an NC booking URL and lies in NC',
    (_, park) => {
      expect(park.bookingUrl).toMatch(
        /^https:\/\/northcarolinastateparks\.reserveamerica\.com\/unifSearchInterface\.do\?interface=checkcamp&contractCode=NC&parkId=\d+$/,
      )
      expect(park.lat).toBeGreaterThanOrEqual(33.8)
      expect(park.lat).toBeLessThanOrEqual(36.6)
      expect(park.lng).toBeGreaterThanOrEqual(-84.4)
      expect(park.lng).toBeLessThanOrEqual(-75.4)
    },
  )
})
