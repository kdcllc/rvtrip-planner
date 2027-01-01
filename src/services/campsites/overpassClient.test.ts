import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const SEARCH = { lat: 38.5, lng: -109.5, radiusMi: 25 }
const DAY = 86_400_000

const fixture = {
  elements: [
    {
      type: 'node',
      id: 1,
      lat: 38.6,
      lon: -109.6,
      tags: {
        tourism: 'camp_site',
        name: 'Red Cliffs',
        operator: 'BLM',
        website: 'https://blm.example',
        phone: '555',
        maxlength: '10',
        power_supply: 'yes',
        drinking_water: 'yes',
      },
    },
    {
      type: 'way',
      id: 2,
      center: { lat: 38.7, lon: -109.7 },
      tags: { tourism: 'caravan_site', name: 'RV Ranch', website: 'http://plain.example' },
    },
    { type: 'node', id: 3, lat: 1, lon: 1, tags: { tourism: 'camp_site' } },
    { type: 'node', id: 4, lat: 1, lon: 1, tags: { tourism: 'camp_site', name: 'Tents', caravans: 'no', motorhome: 'no' } },
    { type: 'node', id: 5, lat: 1, lon: 1, tags: { tourism: 'camp_site', name: 'Hike in', backcountry: 'yes' } },
  ],
}

const reply = (body: unknown = fixture, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

const load = () => import('./overpassClient')

beforeEach(() => {
  vi.resetModules()
  window.localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-01T00:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
})

describe('fetchOsmCampgrounds', () => {
  it('maps named RV-capable elements and drops unnamed and tent-only ones', async () => {
    const { fetchOsmCampgrounds } = await load()
    const result = await fetchOsmCampgrounds(SEARCH, { fetchImpl: reply() })
    expect(result).toEqual([
      expect.objectContaining({
        id: 'osm:node/1',
        name: 'Red Cliffs',
        lat: 38.6,
        lng: -109.6,
        sources: ['osm'],
        operator: 'BLM',
        websiteUrl: 'https://blm.example',
        phone: '555',
        rvMaxLengthFt: 33,
        hookups: 'water-electric',
      }),
      expect.objectContaining({ id: 'osm:way/2', name: 'RV Ranch', lat: 38.7, lng: -109.7 }),
    ])
    expect(result[1].websiteUrl).toBeUndefined()
  })

  it('serves a second call within 7 days from localStorage, then refetches', async () => {
    const first = reply()
    const original = await (await load()).fetchOsmCampgrounds(SEARCH, { fetchImpl: first })

    // A fresh module reads only what was persisted.
    vi.resetModules()
    vi.setSystemTime(new Date(Date.now() + 7 * DAY - 1000))
    const second = reply()
    const { fetchOsmCampgrounds } = await load()
    const cached = await fetchOsmCampgrounds(SEARCH, { fetchImpl: second })
    expect(cached.map((c) => c.id)).toEqual(original.map((c) => c.id))
    expect(second).not.toHaveBeenCalled()

    vi.setSystemTime(new Date(Date.now() + 2000))
    await fetchOsmCampgrounds(SEARCH, { fetchImpl: second })
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('shares one request between concurrent callers', async () => {
    const { fetchOsmCampgrounds } = await load()
    const fetchImpl = reply()
    await Promise.all([
      fetchOsmCampgrounds(SEARCH, { fetchImpl }),
      fetchOsmCampgrounds(SEARCH, { fetchImpl }),
    ])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('returns [] when nothing is there', async () => {
    const { fetchOsmCampgrounds } = await load()
    expect(await fetchOsmCampgrounds(SEARCH, { fetchImpl: reply({ elements: [] }) })).toEqual([])
  })

  it.each([
    ['429', () => reply({}, 429)],
    ['504', () => reply({}, 504)],
    ['a malformed body', () => reply({})],
    ['a query timeout remark', () => reply({ elements: [], remark: 'runtime error: timed out' })],
    ['a network failure', () => vi.fn(async () => Promise.reject(new TypeError('net'))) as unknown as typeof fetch],
  ])('throws OsmUnavailableError on %s and does not cache it', async (_, make) => {
    const { fetchOsmCampgrounds, OsmUnavailableError } = await load()
    await expect(fetchOsmCampgrounds(SEARCH, { fetchImpl: make() })).rejects.toBeInstanceOf(
      OsmUnavailableError,
    )
    const retry = reply()
    await fetchOsmCampgrounds(SEARCH, { fetchImpl: retry })
    expect(retry).toHaveBeenCalledTimes(1)
  })
})
