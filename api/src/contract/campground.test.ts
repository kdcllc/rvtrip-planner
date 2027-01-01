import { describe, expect, it } from 'vitest'
import { CampgroundSchema, CampgroundSearchQuerySchema } from './campground'
import { TripStopSchema } from './trip'

const valid = {
  id: 'ridb:123',
  name: 'Devils Garden',
  lat: 38.7,
  lng: -109.6,
  source: 'ridb',
  sources: ['ridb'],
  state: 'UT',
  rvMaxLengthFt: 30,
  hookups: 'none',
  reservable: true,
  bookingUrl: 'https://www.recreation.gov/camping/campgrounds/123',
  websiteUrl: 'https://example.org',
  phone: '555',
  bookingWindow: { monthsAhead: 6, maxNights: 14 },
  distanceMi: 3.2,
}

describe('CampgroundSchema', () => {
  it('accepts a full campground unchanged', () => {
    expect(CampgroundSchema.parse(valid)).toEqual(valid)
  })

  it.each([
    ['a non-https bookingUrl', { bookingUrl: 'http://www.recreation.gov/x' }],
    ['a javascript bookingUrl', { bookingUrl: 'javascript:alert(1)' }],
    ['empty sources', { sources: [] }],
    ['lat 91', { lat: 91 }],
  ])('rejects %s', (_, patch) => {
    expect(CampgroundSchema.safeParse({ ...valid, ...patch }).success).toBe(false)
  })
})

describe('CampgroundSearchQuerySchema', () => {
  it('coerces text values and defaults the radius to 25', () => {
    expect(CampgroundSearchQuerySchema.parse({ lat: '38.5', lng: '-109.5' })).toEqual({
      lat: 38.5,
      lng: -109.5,
      radiusMi: 25,
    })
  })

  it.each(['4', '101', '10.5'])('rejects radius %s', (radiusMi) => {
    expect(CampgroundSearchQuerySchema.safeParse({ lat: '1', lng: '2', radiusMi }).success).toBe(false)
  })
})

describe('TripStopSchema source names', () => {
  const stop = { id: 's', label: 'L', address: 'A', startDate: '', endDate: '' }

  it.each(['Recreation.gov', 'SC State Parks', 'NC State Parks', 'Harvest Hosts'])(
    'parses %s',
    (name) => {
      expect(TripStopSchema.parse({ ...stop, source: { name } }).source?.name).toBe(name)
    },
  )
})
