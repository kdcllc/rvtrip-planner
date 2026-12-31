import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  validate: vi.fn(),
  registered: [] as Array<{ name: string; opts: Record<string, unknown> }>,
}))
vi.mock('mssql', () => ({ default: {} }))
vi.mock('@azure/functions', () => ({
  app: { http: (name: string, opts: Record<string, unknown>) => h.registered.push({ name, opts }) },
}))
vi.mock('../shared/session', () => ({ validateSession: h.validate }))

const URL_FIXED = 'https://www.fueleconomy.gov/ws/rest/fuelprices'
const HOUR = 3_600_000
const START = Date.parse('2026-12-31T12:00:00Z')

const xml = (regular = '3.10') =>
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><fuelPrices><cng>2.96</cng><diesel>3.75</diesel>' +
  `<e85>2.60</e85><electric>0.17</electric><midgrade>3.60</midgrade><premium>3.95</premium><regular>${regular}</regular></fuelPrices>`

let now: number
let fetchMock: ReturnType<typeof vi.fn>
let mod: typeof import('./nationalFuelPrices')

const req = (query = '') => ({ method: 'GET', query: new URLSearchParams(query), headers: { get: () => null } }) as never
const call = (query = '') => mod.getNationalFuelPrices(req(query), undefined, { fetch: fetchMock as never, now: () => now })
const reply = (body: string, status = 200) => fetchMock.mockResolvedValueOnce(new Response(body, { status }))
const unavailable = { status: 502, jsonBody: { error: 'Fuel prices are unavailable', code: 'UPSTREAM_UNAVAILABLE' } }

beforeEach(async () => {
  vi.resetModules()
  h.validate.mockReset().mockResolvedValue({ id: 'u1' })
  h.registered.length = 0
  now = START
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('live network'))))
  mod = await import('./nationalFuelPrices')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('GET /api/fuel-prices/national', () => {
  it('registers the GET route', () => {
    expect(h.registered).toEqual([
      {
        name: 'getNationalFuelPrices',
        opts: { route: 'fuel-prices/national', methods: ['GET'], authLevel: 'anonymous', handler: mod.getNationalFuelPrices },
      },
    ])
  })

  it('returns 401 without a session and makes no upstream call', async () => {
    h.validate.mockResolvedValue(null)
    expect((await call()).status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns the exact parsed shape with a cache header, from the fixed URL only', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    reply(xml())
    const res = await call('url=https://evil.example&regular=1')
    expect(res).toEqual({
      status: 200,
      headers: { 'Cache-Control': 'public, max-age=3600' },
      jsonBody: {
        regular: 3.1,
        midgrade: 3.6,
        premium: 3.95,
        diesel: 3.75,
        source: 'fueleconomy.gov',
        fetchedAt: '2026-12-31T12:00:00.000Z',
      },
    })
    expect(timeout).toHaveBeenCalledWith(8000)
    expect(fetchMock).toHaveBeenCalledWith(URL_FIXED, {
      headers: { Accept: 'application/xml' },
      signal: timeout.mock.results[0].value,
    })
  })

  it('omits optional grades that are absent or non-numeric', async () => {
    reply('<fuelPrices><regular>3</regular><diesel>n/a</diesel></fuelPrices>')
    expect((await call()).jsonBody).toEqual({ regular: 3, source: 'fueleconomy.gov', fetchedAt: '2026-12-31T12:00:00.000Z' })
  })

  it('serves the cache for an hour, then refetches', async () => {
    reply(xml('3.10'))
    reply(xml('3.20'))
    await call()
    now = START + HOUR - 1
    expect((await call()).jsonBody).toMatchObject({ regular: 3.1 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    now = START + HOUR
    expect((await call()).jsonBody).toMatchObject({ regular: 3.2, fetchedAt: '2026-12-31T13:00:00.000Z' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not serve stale data when the refresh after expiry fails', async () => {
    reply(xml())
    await call()
    now = START + HOUR
    reply('down', 500)
    expect(await call()).toEqual(unavailable)
  })

  it.each([
    ['non-2xx', () => reply(xml(), 503)],
    ['truncated XML', () => reply('<fuelPrices><regular>3.10</regular>')],
    ['HTML body', () => reply('<html><body>secret upstream text</body></html>')],
    ['missing regular', () => reply('<fuelPrices><diesel>3.75</diesel></fuelPrices>')],
    ['non-numeric regular', () => reply(xml('n/a'))],
    ['timeout', () => fetchMock.mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'))],
    ['network failure', () => fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))],
  ])('returns 502 on %s without caching it', async (_name, arrange) => {
    arrange()
    expect(await call()).toEqual(unavailable)
    reply(xml())
    expect((await call()).status).toBe(200)
  })
})
