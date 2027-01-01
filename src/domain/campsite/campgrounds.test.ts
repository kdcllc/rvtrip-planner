import { describe, expect, it } from 'vitest'
import type { Campground, CampgroundSource } from '@contract/campground'
import { distanceMi, mergeCampgrounds, nearbyStateParks, stayFieldsFor } from './campgrounds'

const center = { lat: 35, lng: -82 }
// One degree of latitude is about 69.09 miles.
const north = (miles: number) => 35 + miles / 69.09

const camp = (
  name: string,
  source: CampgroundSource,
  miles: number,
  extra: Partial<Campground> = {},
): Campground => ({
  id: `${source === 'state-park' ? 'sc' : source}:${name.replace(/\s/g, '-')}-${miles}`,
  name,
  lat: north(miles),
  lng: -82,
  source,
  sources: [source],
  ...extra,
})

describe('distanceMi', () => {
  it('measures great-circle miles', () => {
    expect(distanceMi(center, { lat: 36, lng: -82 })).toBeCloseTo(69.09, 1)
  })
})

describe('mergeCampgrounds', () => {
  it('merges a RIDB and an OSM entry of one place, keeping both sources', () => {
    const result = mergeCampgrounds(
      [
        [camp('Croft State Park', 'osm', 10.2, { phone: '555', rvMaxLengthFt: 20 })],
        [camp('Croft State Park Campground', 'ridb', 10, { rvMaxLengthFt: 40 })],
      ],
      center,
    )
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      name: 'Croft State Park Campground',
      sources: ['ridb', 'osm'],
      rvMaxLengthFt: 40,
      phone: '555',
    })
    expect(result[0].distanceMi).toBeCloseTo(10, 1)
  })

  it('keeps different names 0.3 mi apart, and generic-only names, separate', () => {
    const result = mergeCampgrounds(
      [
        [camp('Pine Hollow', 'osm', 1), camp('Bear Creek', 'ridb', 1.3)],
        [camp('Campground', 'osm', 5), camp('Recreation Area', 'ridb', 5.1)],
      ],
      center,
    )
    expect(result.map((c) => c.name)).toEqual([
      'Pine Hollow',
      'Bear Creek',
      'Campground',
      'Recreation Area',
    ])
    expect(result.map((c) => Number(c.distanceMi.toFixed(1)))).toEqual([1, 1.3, 5, 5.1])
  })

  it('keeps the same name more than 0.5 mi apart separate', () => {
    expect(mergeCampgrounds([[camp('Bear', 'osm', 1), camp('Bear', 'ridb', 2)]], center)).toHaveLength(2)
  })

  it('returns [] for no results', () => {
    expect(mergeCampgrounds([[], []], center)).toEqual([])
  })
})

describe('nearbyStateParks', () => {
  it('keeps parks within the radius, nearest first', () => {
    const parks = [camp('Far', 'state-park', 30), camp('B', 'state-park', 20), camp('A', 'state-park', 2)]
    expect(nearbyStateParks(center, 25, parks).map((p) => p.name)).toEqual(['A', 'B'])
  })
})

describe('stayFieldsFor', () => {
  const url = 'https://x.example/book'

  it.each([
    ['SC State Parks', camp('p', 'state-park', 0, { state: 'SC', bookingUrl: url }), url],
    ['NC State Parks', camp('p', 'state-park', 0, { state: 'NC', bookingUrl: url }), url],
    [
      'Recreation.gov',
      { ...camp('p', 'ridb', 0), id: 'ridb:77' },
      'https://www.recreation.gov/camping/campgrounds/77',
    ],
    ['Other', camp('p', 'osm', 0, { websiteUrl: url }), url],
    ['Other', camp('p', 'osm', 0), ''],
    ['SC State Parks', camp('p', 'ridb', 0, { sources: ['state-park', 'ridb'], state: 'SC', bookingUrl: url }), url],
  ] as const)('maps to %s', (sourceName, campground, sourceUrl) => {
    expect(stayFieldsFor(campground)).toEqual({ sourceName, sourceUrl })
  })
})
