import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('./db', () => ({
  query: h.query,
  sql: { NVarChar: (n: unknown) => `nvarchar(${String(n)})`, MAX: 'max', Bit: 'bit' },
}))

import { cacheKey, readCache, writeCache } from './campgroundCache'

const camp = {
  id: 'ridb:1',
  name: 'A',
  lat: 1,
  lng: 2,
  source: 'ridb' as const,
  sources: ['ridb' as const] as ['ridb'],
}
const fetchedAt = new Date('2027-01-01T00:00:00Z')
const row = (payload: string) => ({ recordset: [{ payload, is_complete: false, fetched_at: fetchedAt }] })

beforeEach(() => {
  h.query.mockReset()
})

describe('cacheKey', () => {
  it('shares one key inside a 0.1 degree cell and radius', () => {
    expect(cacheKey(38.51, -109.54, 25)).toBe(cacheKey(38.49, -109.46, 25))
    expect(cacheKey(38.5, -109.5, 25)).not.toBe(cacheKey(38.5, -109.5, 10))
    expect(cacheKey(-0.01, 0.01, 25)).toBe('0.0,0.0,25')
  })
})

describe('readCache', () => {
  it('returns the parsed entry for the key', async () => {
    h.query.mockResolvedValue(row(JSON.stringify([camp])))
    expect(await readCache('k')).toEqual({ campgrounds: [camp], fetchedAt, complete: false })
    expect(h.query.mock.calls[0][1].key.value).toBe('k')
  })

  it.each([
    ['no row', { recordset: [] }],
    ['invalid JSON', row('{')],
    ['a payload off the contract', row('[{"id":"x"}]')],
  ])('returns null for %s', async (_, result) => {
    h.query.mockResolvedValue(result)
    expect(await readCache('k')).toBeNull()
  })
})

describe('writeCache', () => {
  it('upserts the payload and completeness under the key', async () => {
    h.query.mockResolvedValue({ recordset: [] })
    await writeCache('k', [camp], false)
    const [text, params] = h.query.mock.calls[0]
    expect(text).toMatch(/^MERGE dbo\.campground_cache/)
    expect(params.key.value).toBe('k')
    expect(JSON.parse(params.payload.value)).toEqual([camp])
    expect(params.complete.value).toBe(false)
  })
})
