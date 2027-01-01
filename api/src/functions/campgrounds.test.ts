import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Campground } from '../contract/campground'
import { RidbRateLimitedError, RidbUnavailableError } from '../shared/ridb'

const h = vi.hoisted(() => ({
  validate: vi.fn(),
  key: vi.fn(),
  read: vi.fn(),
  write: vi.fn(),
  search: vi.fn(),
  summary: vi.fn(),
  Unavailable: null as unknown as new () => Error,
}))
vi.mock('@azure/functions', () => ({ app: { http: vi.fn() } }))
vi.mock('../shared/session', () => ({ validateSession: h.validate }))
vi.mock('../shared/config', () => ({ getRidbApiKey: h.key }))
vi.mock('../shared/db', () => {
  class DatabaseUnavailableError extends Error {}
  h.Unavailable = DatabaseUnavailableError
  return { query: vi.fn(), sql: {}, DatabaseUnavailableError }
})
vi.mock('../shared/campgroundCache', async (importActual) => ({
  ...(await importActual<typeof import('../shared/campgroundCache')>()),
  readCache: h.read,
  writeCache: h.write,
}))
vi.mock('../shared/ridb', async (importActual) => ({
  ...(await importActual<typeof import('../shared/ridb')>()),
  searchFacilities: h.search,
  campsiteSummary: h.summary,
}))
vi.mock('../shared/http', () => ({
  json: (b: unknown, status = 200) => ({ status, jsonBody: b }),
  error: (status: number, message: string) => ({ status, jsonBody: { error: message } }),
  fromException: (e: unknown) => ({ status: e instanceof h.Unavailable ? 503 : 500 }),
}))

import { getCampgrounds } from './campgrounds'

const NOW = new Date('2027-01-01T12:00:00Z')
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000)

const camp = (n: number, extra: Partial<Campground> = {}): Campground => ({
  id: `ridb:${n}`,
  name: `Camp ${n}`,
  lat: 38 + n / 100,
  lng: -109,
  source: 'ridb',
  sources: ['ridb'],
  reservable: true,
  ...extra,
})

const call = async (q: Record<string, string> = { lat: '38', lng: '-109' }) =>
  (await getCampgrounds({ query: new URLSearchParams(q) } as never)) as {
    status: number
    jsonBody: { campgrounds: Campground[]; federal: string; error?: string }
  }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  for (const m of [h.validate, h.key, h.read, h.write, h.search, h.summary]) m.mockReset()
  h.validate.mockResolvedValue({ id: 'u' })
  h.key.mockReturnValue('k')
  h.read.mockResolvedValue(null)
  h.search.mockResolvedValue([])
  h.summary.mockResolvedValue({})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('GET /api/campgrounds', () => {
  it('returns 401 without a session and calls nothing', async () => {
    h.validate.mockResolvedValue(null)
    expect((await call()).status).toBe(401)
    expect(h.search).not.toHaveBeenCalled()
    expect(h.read).not.toHaveBeenCalled()
  })

  it.each([
    { lat: 'abc', lng: '1' },
    { lat: '', lng: '1' },
    { lat: '1' },
    { lat: '1', lng: '  ' },
    { lat: '91', lng: '1' },
    { lat: '1', lng: '1', radiusMi: '3' },
  ])('returns 400 for %j', async (query) => {
    expect((await call(query as Record<string, string>)).status).toBe(400)
    expect(h.search).not.toHaveBeenCalled()
  })

  it('reports federal unavailable with no key', async () => {
    h.key.mockReturnValue(null)
    const res = await call()
    expect(res.status).toBe(200)
    expect(res.jsonBody).toEqual({ campgrounds: [], federal: 'unavailable' })
    expect(h.search).not.toHaveBeenCalled()
  })

  it('clamps the RIDB radius to 25 miles', async () => {
    await call({ lat: '38', lng: '-109', radiusMi: '50' })
    expect(h.search.mock.calls[0][0]).toEqual({ lat: 38, lng: -109, radiusMi: 25 })
  })

  it.each([
    ['complete, 6 days old', true, 6],
    ['partial, 1 day old', false, 1],
  ])('serves a fresh cache (%s) without calling RIDB', async (_, complete, age) => {
    h.read.mockResolvedValue({ campgrounds: [camp(1)], complete, fetchedAt: daysAgo(age) })
    expect((await call()).jsonBody).toEqual({ campgrounds: [camp(1)], federal: 'ok' })
    expect(h.search).not.toHaveBeenCalled()
  })

  it.each([
    ['complete, 8 days old', true, 8],
    ['partial, 2 days old', false, 2],
  ])('refreshes a stale cache (%s)', async (_, complete, age) => {
    h.read.mockResolvedValue({ campgrounds: [camp(1)], complete, fetchedAt: daysAgo(age) })
    h.search.mockResolvedValue([camp(2)])
    expect((await call()).jsonBody.campgrounds.map((c) => c.id)).toEqual(['ridb:2'])
  })

  it('on a miss calls RIDB, adds RV data and writes a complete cache', async () => {
    h.search.mockResolvedValue([camp(1), camp(2, { reservable: false })])
    h.summary.mockResolvedValue({ rvMaxLengthFt: 35, hookups: 'full' })
    const res = await call()
    const expected = [camp(1, { rvMaxLengthFt: 35, hookups: 'full' }), camp(2, { reservable: false })]
    expect(res.jsonBody).toEqual({ campgrounds: expected, federal: 'ok' })
    expect(h.summary.mock.calls.map((c) => c[0])).toEqual(['1'])
    expect(h.write).toHaveBeenCalledWith('38.0,-109.0,25', expected, true)
  })

  it('asks for details of at most the 10 nearest reservable facilities', async () => {
    h.search.mockResolvedValue(Array.from({ length: 12 }, (_, i) => camp(12 - i)))
    await call()
    expect(h.summary.mock.calls.map((c) => c[0])).toEqual(
      Array.from({ length: 10 }, (_, i) => String(i + 1)),
    )
  })

  it('stops at a 429 on the 3rd campsite call and caches the partial result', async () => {
    h.search.mockResolvedValue([camp(1), camp(2), camp(3), camp(4)])
    h.summary
      .mockResolvedValueOnce({ rvMaxLengthFt: 20 })
      .mockResolvedValueOnce({ rvMaxLengthFt: 25 })
      .mockRejectedValueOnce(new RidbRateLimitedError())
    const res = await call()
    expect(res.jsonBody.campgrounds.map((c) => c.rvMaxLengthFt)).toEqual([20, 25, undefined, undefined])
    expect(res.jsonBody.federal).toBe('ok')
    expect(h.summary).toHaveBeenCalledTimes(3)
    expect(h.write).toHaveBeenCalledWith(expect.any(String), res.jsonBody.campgrounds, false)
  })

  it('returns stale cache data when the facilities call is rate limited', async () => {
    h.read.mockResolvedValue({ campgrounds: [camp(1)], complete: true, fetchedAt: daysAgo(30) })
    h.search.mockRejectedValue(new RidbRateLimitedError())
    expect((await call()).jsonBody).toEqual({ campgrounds: [camp(1)], federal: 'ok' })
    expect(h.write).not.toHaveBeenCalled()
  })

  it.each([
    ['rate-limited', new RidbRateLimitedError()],
    ['unavailable', new RidbUnavailableError('x')],
  ])('with no cache reports %s', async (federal, err) => {
    h.search.mockRejectedValue(err)
    expect((await call()).jsonBody).toEqual({ campgrounds: [], federal })
  })

  it('still answers from RIDB when the database is down', async () => {
    h.read.mockRejectedValue(new h.Unavailable())
    h.search.mockResolvedValue([camp(1)])
    expect((await call()).jsonBody.campgrounds).toHaveLength(1)
    expect(h.write).not.toHaveBeenCalled()
  })

  it('returns 503 when both the database and RIDB are down', async () => {
    h.read.mockRejectedValue(new h.Unavailable())
    h.search.mockRejectedValue(new RidbUnavailableError('x'))
    expect((await call()).status).toBe(503)
  })
})
