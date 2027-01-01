import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchMock = vi.fn<typeof fetch>()
const ok = () => new Response(JSON.stringify({ regular: 3.21 }), { status: 200 })
const unavailable = () => new Response('{}', { status: 502 })

/** A fresh singleton, so neither cache layer leaks between tests. */
const loadService = async () => (await import('./gasPriceService')).gasPriceService

beforeEach(() => {
  vi.resetModules()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('gasPriceService caching', () => {
  it('does not cache the fallback, so the next call retries the primary', async () => {
    fetchMock.mockResolvedValueOnce(unavailable()).mockResolvedValueOnce(ok())
    const service = await loadService()

    const first = await service.getPriceForState('TX')
    expect(first.source).toBe('Hardcoded Fallback')
    expect(service.getCacheStats().size).toBe(0)

    const second = await service.getPriceForState('TX')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(second.pricePerGallon).toBe(3.21)
  })

  it('caches a success', async () => {
    fetchMock.mockImplementation(async () => ok())
    const service = await loadService()

    const first = await service.getPriceForState('TX')
    expect(await service.getPriceForState('TX')).toEqual(first)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(service.getCacheStats().size).toBe(1)
  })
})
