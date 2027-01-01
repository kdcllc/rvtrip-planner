import { describe, expect, it, vi } from 'vitest'
import type { Campground } from '@contract/campground'
import { removeCampgrounds, showCampgrounds } from './campgroundLayer'

const camps = [1, 2].map(
  (n): Campground => ({
    id: `osm:node/${n}`,
    name: `C${n}`,
    lat: n,
    lng: -n,
    source: 'osm',
    sources: ['osm'],
  }),
)

const fakeMap = () => {
  const setData = vi.fn()
  const sources = new Map<string, unknown>()
  const layers: string[] = []
  return {
    setData,
    sources,
    layers,
    addSource: vi.fn((id: string, source: unknown) => void sources.set(id, source)),
    addLayer: vi.fn((layer: { id: string }) => void layers.push(layer.id)),
    getSource: (id: string) => (sources.has(id) ? { setData } : undefined),
    getLayer: (id: string) => layers.includes(id),
    removeLayer: (id: string) => void layers.splice(layers.indexOf(id), 1),
    removeSource: (id: string) => void sources.delete(id),
  }
}

describe('campgroundLayer', () => {
  it('adds one feature per campground, flagging the selected one', () => {
    const map = fakeMap()
    showCampgrounds(map as never, camps, 'osm:node/2')
    expect(map.sources.get('campgrounds')).toMatchObject({
      type: 'geojson',
      data: {
        features: [
          { geometry: { coordinates: [-1, 1] }, properties: { id: 'osm:node/1', selected: false } },
          { geometry: { coordinates: [-2, 2] }, properties: { id: 'osm:node/2', selected: true } },
        ],
      },
    })
    expect(map.layers).toContain('campgrounds')
    expect(map.layers.at(-1)).toBe('campgrounds-hit')
  })

  it('updates the data instead of adding again, and removes everything', () => {
    const map = fakeMap()
    showCampgrounds(map as never, camps, null)
    showCampgrounds(map as never, [camps[0]], null)
    expect(map.addSource).toHaveBeenCalledTimes(1)
    expect(map.setData.mock.calls[0][0].features).toHaveLength(1)
    removeCampgrounds(map as never)
    expect(map.layers).toEqual([])
    expect(map.sources.size).toBe(0)
  })
})
