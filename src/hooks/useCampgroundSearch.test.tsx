import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Campground } from '@contract/campground'
import { fetchFederalCampgrounds } from '../services/campsites/campgroundsApiClient'
import { fetchOsmCampgrounds } from '../services/campsites/overpassClient'
import { CampgroundSearchProvider } from './CampgroundSearchProvider'
import { useCampgroundSearch } from './useCampgroundSearch'

vi.mock('../services/campsites/campgroundsApiClient', () => ({ fetchFederalCampgrounds: vi.fn() }))
vi.mock('../services/campsites/overpassClient', () => ({ fetchOsmCampgrounds: vi.fn() }))

// Aiken State Park, SC.
const center = { lat: 33.5488, lng: -81.4861 }

const camp = (id: string, lat = center.lat): Campground => {
  const source = id.startsWith('ridb') ? 'ridb' : 'osm'
  return { id, name: id, lat, lng: center.lng, source, sources: [source] }
}

let tripId = 't1'
const wrapper = ({ children }: { children: ReactNode }) => (
  <CampgroundSearchProvider tripId={tripId}>{children}</CampgroundSearchProvider>
)
const setup = () => renderHook(() => useCampgroundSearch(), { wrapper })
type Hook = ReturnType<typeof setup>['result']
const search = (result: Hook, stopId = 's1') =>
  act(() => result.current.search(stopId, center, 25))

beforeEach(() => {
  tripId = 't1'
  vi.mocked(fetchOsmCampgrounds).mockReset().mockResolvedValue([])
  vi.mocked(fetchFederalCampgrounds).mockReset().mockResolvedValue({ campgrounds: [], federal: 'ok' })
})

describe('campground search hook', () => {
  it('keeps state-park and federal results when OSM fails', async () => {
    vi.mocked(fetchOsmCampgrounds).mockRejectedValue(new Error('429'))
    vi.mocked(fetchFederalCampgrounds).mockResolvedValue({
      campgrounds: [camp('ridb:1'), camp('ridb:far', center.lat + 2)],
      federal: 'ok',
    })
    const { result } = setup()
    await search(result)

    const ids = result.current.campgrounds.map((c) => c.id)
    expect(ids).toContain('sc:aiken')
    expect(ids).toContain('ridb:1')
    expect(ids).not.toContain('ridb:far')
    expect(result.current.notices).toEqual(['osm-unavailable'])
    expect(result.current).toMatchObject({ status: 'done', stopId: 's1', radiusMi: 25, center })
  })

  it.each([
    ['federal-unavailable', () => Promise.reject(new Error('x'))],
    ['federal-unavailable', () => Promise.resolve({ campgrounds: [], federal: 'unavailable' as const })],
    ['federal-rate-limited', () => Promise.resolve({ campgrounds: [], federal: 'rate-limited' as const })],
  ])('reports %s', async (notice, impl) => {
    vi.mocked(fetchFederalCampgrounds).mockImplementation(impl)
    const { result } = setup()
    await search(result)
    expect(result.current.notices).toEqual([notice])
  })

  it('keeps only the second of two rapid searches and aborts the first', async () => {
    let resolveFirst!: (value: Campground[]) => void
    vi.mocked(fetchOsmCampgrounds)
      .mockReturnValueOnce(new Promise((done) => (resolveFirst = done)))
      .mockResolvedValueOnce([camp('osm:second')])
    const { result } = setup()
    let first!: Promise<void>
    act(() => {
      first = result.current.search('s1', center, 25)
    })
    await search(result, 's2')
    await act(async () => {
      resolveFirst([camp('osm:first')])
      await first
    })

    expect(result.current.stopId).toBe('s2')
    const ids = result.current.campgrounds.map((c) => c.id)
    expect(ids).toContain('osm:second')
    expect(ids).not.toContain('osm:first')
    expect(vi.mocked(fetchOsmCampgrounds).mock.calls[0][1]?.signal?.aborted).toBe(true)
  })

  it('selects a result and clears everything', async () => {
    const { result } = setup()
    await search(result)
    act(() => result.current.select('sc:aiken'))
    expect(result.current.selectedId).toBe('sc:aiken')
    act(() => result.current.clear())
    expect(result.current).toMatchObject({ status: 'idle', campgrounds: [], selectedId: null })
  })

  it('clears results when the trip changes', async () => {
    const { result, rerender } = setup()
    await search(result)
    expect(result.current.campgrounds.length).toBeGreaterThan(0)
    tripId = 't2'
    rerender()
    expect(result.current).toMatchObject({ status: 'idle', campgrounds: [], stopId: null })
  })

  it('is inert outside a provider', async () => {
    const { result } = renderHook(() => useCampgroundSearch())
    await act(() => result.current.search('s', center, 25))
    expect(result.current).toMatchObject({ status: 'idle', campgrounds: [] })
    expect(fetchOsmCampgrounds).not.toHaveBeenCalled()
  })
})
