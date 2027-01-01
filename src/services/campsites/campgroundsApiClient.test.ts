import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiGet } from '../auth/apiClient'
import { fetchFederalCampgrounds } from './campgroundsApiClient'

vi.mock('../auth/apiClient', () => ({ apiGet: vi.fn() }))

const SEARCH = { lat: 38.5, lng: -109.5, radiusMi: 25 }
const body = { campgrounds: [], federal: 'rate-limited' as const }

beforeEach(() => {
  vi.mocked(apiGet).mockReset()
})

describe('fetchFederalCampgrounds', () => {
  it('requests the search and returns the parsed response', async () => {
    vi.mocked(apiGet).mockResolvedValue({ kind: 'success', status: 200, data: body })
    expect(await fetchFederalCampgrounds(SEARCH)).toEqual(body)
    expect(apiGet).toHaveBeenCalledWith('/api/campgrounds?lat=38.5&lng=-109.5&radiusMi=25')
  })

  it('resolves a 503 as federal unavailable', async () => {
    vi.mocked(apiGet).mockResolvedValue({ kind: 'database-waking', status: 503 })
    expect(await fetchFederalCampgrounds(SEARCH)).toEqual({ campgrounds: [], federal: 'unavailable' })
  })

  it.each([
    ['an expired session', { kind: 'auth-failure', status: 401, error: 'Unauthorized' }, 401],
    ['a server error', { kind: 'error', status: 500, error: 'boom' }, 500],
    ['a network failure', { kind: 'error', status: 0, error: 'Network error' }, 0],
    ['a malformed response', { kind: 'success', status: 200, data: { nope: 1 } }, 200],
  ])('throws on %s', async (_, result, status) => {
    vi.mocked(apiGet).mockResolvedValue(result as never)
    await expect(fetchFederalCampgrounds(SEARCH)).rejects.toMatchObject({
      name: 'FederalCampgroundsError',
      status,
    })
  })
})
