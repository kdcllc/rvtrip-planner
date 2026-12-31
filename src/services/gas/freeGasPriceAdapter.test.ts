import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FreeGasPriceAdapter } from './freeGasPriceAdapter'

const fetchMock = vi.fn<typeof fetch>()

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const proxyBody = {
  regular: 3.21,
  source: 'fueleconomy.gov',
  fetchedAt: '2026-01-01T00:00:00.000Z',
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('FreeGasPriceAdapter', () => {
  it('reads the regular price from the same-origin proxy', async () => {
    fetchMock.mockResolvedValue(jsonResponse(proxyBody))

    const result = await new FreeGasPriceAdapter().getPriceForState('tx')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/fuel-prices/national')
    expect(init).toMatchObject({ method: 'GET', credentials: 'same-origin' })
    expect(result).toMatchObject({
      state: 'TX',
      pricePerGallon: 3.21,
      source: 'FuelEconomy.gov (National Avg)',
    })
    expect(result.error).toBeUndefined()
  })

  it.each([
    ['a 401 response', () => jsonResponse({ error: 'Unauthorized' }, 401)],
    [
      'a 502 response',
      () => jsonResponse({ error: 'x', code: 'UPSTREAM_UNAVAILABLE' }, 502),
    ],
    ['a non-2xx response carrying a price', () => jsonResponse(proxyBody, 500)],
    ['bad JSON', () => new Response('<fuelPrices>', { status: 200 })],
    ['a missing price', () => jsonResponse({})],
    ['a string price', () => jsonResponse({ regular: '3.21' })],
    ['a zero price', () => jsonResponse({ regular: 0 })],
    ['a negative price', () => jsonResponse({ regular: -1 })],
    [
      'a non-finite price',
      () => new Response('{"regular":1e999}', { status: 200 }),
    ],
  ])('returns 0 with an error for %s', async (_name, respond) => {
    fetchMock.mockResolvedValue(respond())

    const result = await new FreeGasPriceAdapter().getPriceForState('TX')

    expect(result.pricePerGallon).toBe(0)
    expect(result.error).toBeTruthy()
  })

  it('returns 0 with an error on a network error', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

    const result = await new FreeGasPriceAdapter().getPriceForState('TX')

    expect(result.pricePerGallon).toBe(0)
    expect(result.error).toBeTruthy()
  })

  it('caches a result per state for 6 hours', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fetchMock.mockImplementation(async () => jsonResponse(proxyBody))
    const adapter = new FreeGasPriceAdapter()

    const first = await adapter.getPriceForState('tx')
    vi.advanceTimersByTime(6 * 60 * 60 * 1000 - 1)
    expect(await adapter.getPriceForState('TX')).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    await adapter.getPriceForState('TX')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('caches failures too, until the cache is cleared', async () => {
    fetchMock.mockImplementation(async () => jsonResponse({}, 502))
    const adapter = new FreeGasPriceAdapter()

    await adapter.getPriceForState('TX')
    await adapter.getPriceForState('TX')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    adapter.clearCache()
    await adapter.getPriceForState('TX')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
