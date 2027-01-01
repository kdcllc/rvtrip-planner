// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import polyline from '@mapbox/polyline'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TripStop } from '../../domain/trip/types'
import { computeRoute } from '../../services/maps/routesService'
import { TripMap } from './TripMap'

const maps = vi.hoisted(() => [] as Array<Record<string, ReturnType<typeof vi.fn>>>)
const view = vi.hoisted(() => ({ point: { x: 400, y: 300 } }))
const routes = vi.hoisted(() => ({ enabled: false, enable: vi.fn() }))

vi.mock('../../hooks/useRoutesEnabled', () => ({
  useRoutesEnabled: () => [routes.enabled, routes.enable],
}))

vi.mock('maplibre-gl', () => {
  class Map {
    addControl = vi.fn()
    on = vi.fn((event: string, handler: () => void) => {
      if (event === 'load') queueMicrotask(handler)
    })
    off = vi.fn()
    remove = vi.fn()
    resize = vi.fn()
    fitBounds = vi.fn()
    easeTo = vi.fn()
    setCenter = vi.fn()
    setZoom = vi.fn()
    layers: string[] = []
    sources: string[] = []
    addLayer = vi.fn((layer: { id: string }) => {
      this.layers.push(layer.id)
    })
    addSource = vi.fn((id: string) => {
      this.sources.push(id)
    })
    removeLayer = vi.fn((id: string) => {
      this.layers = this.layers.filter((layer) => layer !== id)
    })
    removeSource = vi.fn((id: string) => {
      this.sources = this.sources.filter((source) => source !== id)
    })
    getLayer = vi.fn((id: string) => this.layers.includes(id))
    getSource = vi.fn((id: string) => this.sources.includes(id))
    project = vi.fn(() => view.point)
    getContainer = vi.fn(() => ({ clientWidth: 800, clientHeight: 600 }))
    getBounds = vi.fn(() => ({ contains: () => false }))
    constructor() {
      maps.push(this as unknown as (typeof maps)[number])
    }
  }
  class Marker {
    setLngLat() {
      return this
    }
    addTo() {
      return this
    }
    remove() {}
  }
  class LngLatBounds {
    extend() {}
  }
  return { Map, Marker, LngLatBounds, Popup: class {}, NavigationControl: class {} }
})

// The real module imports the MapLibre worker URL, which Vitest cannot resolve.
vi.mock('../../services/maps/mapUtils', () => ({
  OSM_STYLE: {},
  createStopMarkerElement: () => document.createElement('div'),
  createRouteLabelElement: () => document.createElement('div'),
  formatDurationForLabel: (text: string) => text,
}))
vi.mock('../../services/maps/routesService', () => ({ computeRoute: vi.fn() }))

const observers: Array<{ callback: () => void; observe: unknown; disconnect: unknown }> = []

const stop = (id: string): TripStop =>
  ({ id, label: id, address: id, location: { lat: 1, lng: 2 } }) as TripStop

const one = [stop('a')]
const two = [stop('a'), stop('b')]
const padding = { top: 10, right: 20, bottom: 110, left: 220 }

const renderReady = async (props: Parameters<typeof TripMap>[0]) => {
  const utils = render(<TripMap {...props} />)
  await vi.waitFor(() => expect(utils.queryByText('Loading map...')).toBeNull())
  return { ...utils, map: maps[0] }
}

beforeEach(() => {
  maps.length = 0
  observers.length = 0
  view.point = { x: 400, y: 300 }
  routes.enabled = false
  vi.mocked(computeRoute).mockReset()
  vi.mocked(computeRoute).mockResolvedValue({
    polyline: polyline.encode([
      [1, 2],
      [3, 4],
    ]),
    distanceMeters: 1000,
    duration: '60s',
  } as Awaited<ReturnType<typeof computeRoute>>)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      disconnect = vi.fn()
      callback: () => void
      constructor(callback: () => void) {
        this.callback = callback
        observers.push(this)
      }
    },
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('TripMap layout padding', () => {
  it('passes padding to fitBounds', async () => {
    const { map } = await renderReady({ stops: two, padding })
    expect(map.fitBounds).toHaveBeenLastCalledWith(expect.anything(), { padding, duration: 0 })
  })

  it('fits with 60px when padding is absent', async () => {
    const { map } = await renderReady({ stops: two })
    expect(map.fitBounds).toHaveBeenLastCalledWith(expect.anything(), {
      padding: 60,
      duration: 0,
    })
  })

  it('offsets single-stop centring by the padding', async () => {
    const { map } = await renderReady({ stops: one, padding })
    expect(map.easeTo).toHaveBeenLastCalledWith({
      center: [2, 1],
      zoom: 8,
      offset: [100, -50],
      duration: 0,
    })
  })

  it('pans a stop hidden under the padding, offset to the clear area', async () => {
    view.point = { x: 100, y: 300 }
    const { map, rerender } = await renderReady({ stops: two, padding })
    rerender(<TripMap stops={two} padding={padding} focusRequest={{ stopId: 'a', nonce: 1 }} />)
    expect(map.easeTo).toHaveBeenLastCalledWith(
      expect.objectContaining({ center: [2, 1], offset: [100, -50] }),
    )
  })

  it('does not pan a stop already in the clear area', async () => {
    const { map, rerender } = await renderReady({ stops: two, padding })
    rerender(<TripMap stops={two} padding={padding} focusRequest={{ stopId: 'a', nonce: 1 }} />)
    expect(map.easeTo).not.toHaveBeenCalled()
  })
})

describe('TripMap refit on padding change', () => {
  const moved = { ...padding, bottom: 200 }

  it('fits the stops again with the new padding', async () => {
    const { map, rerender } = await renderReady({ stops: two, padding })
    map.fitBounds.mockClear()
    rerender(<TripMap stops={two} padding={moved} />)
    expect(map.fitBounds).toHaveBeenCalledTimes(1)
    expect(map.fitBounds).toHaveBeenLastCalledWith(expect.anything(), { padding: moved, duration: 0 })
  })

  it.each([
    ['a user gesture', { originalEvent: {} }, 0],
    ['a programmatic move', {}, 1],
  ])('padding change after %s', async (_, event, calls) => {
    const { map, rerender } = await renderReady({ stops: two, padding })
    const movestart = map.on.mock.calls.find(([name]) => name === 'movestart')![1]
    movestart(event)
    map.fitBounds.mockClear()
    rerender(<TripMap stops={two} padding={moved} />)
    expect(map.fitBounds).toHaveBeenCalledTimes(calls)
  })
})

describe('TripMap resizing', () => {
  it('resizes the map when the container changes and disconnects on unmount', async () => {
    const { map, unmount } = await renderReady({ stops: [] })
    expect(observers).toHaveLength(1)
    expect(observers[0].observe).toHaveBeenCalledTimes(1)

    observers[0].callback()
    expect(map.resize).toHaveBeenCalledTimes(1)

    unmount()
    expect(observers[0].disconnect).toHaveBeenCalledTimes(1)
  })
})

describe('TripMap route line', () => {
  type Layer = { id: string; paint: Record<string, string | number> }
  type State = { layers: string[]; sources: string[] }
  const state = (map: (typeof maps)[number]) => map as unknown as State

  const renderRoute = async () => {
    routes.enabled = true
    const utils = await renderReady({ stops: two })
    await vi.waitFor(() => expect(utils.map.addLayer).toHaveBeenCalledTimes(2))
    return utils
  }

  const added = (map: (typeof maps)[number]) =>
    map.addLayer.mock.calls.map(([layer]) => layer as Layer)

  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }

  const contrast = (a: string, b: string) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (high + 0.05) / (low + 0.05)
  }

  afterEach(() => {
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.style.removeProperty('--color-secondary')
  })

  it.each(['light', 'dark'])(
    'adds a white casing before the fixed teal line in the %s theme',
    async (theme) => {
      document.documentElement.setAttribute('data-theme', theme)
      document.documentElement.style.setProperty('--color-secondary', '#22d3ee')
      const { map } = await renderRoute()

      const [casing, main] = added(map)
      expect(casing.id).toBe('route-casing-0')
      expect(casing.paint).toEqual({ 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.9 })
      expect(main.id).toBe('route-line-0')
      expect(main.paint).toEqual({ 'line-color': '#0f766e', 'line-width': 3, 'line-opacity': 1 })
    },
  )

  it('keeps the paint when the theme changes', async () => {
    const { map, rerender } = await renderRoute()
    document.documentElement.setAttribute('data-theme', 'dark')
    rerender(<TripMap stops={two} />)
    expect(map.addLayer).toHaveBeenCalledTimes(2)
    expect(map.removeLayer).not.toHaveBeenCalled()
  })

  it.each(['#f2efe9', '#aad3df', '#ffffff'])('contrasts at least 3:1 with %s', async (tile) => {
    const { map } = await renderRoute()
    const color = added(map)[1].paint['line-color'] as string
    expect(contrast(color, tile)).toBeGreaterThanOrEqual(3)
  })

  it('removes both layers and the source when the route goes away', async () => {
    const { map, rerender } = await renderRoute()
    expect(state(map).layers).toEqual(['route-casing-0', 'route-line-0'])

    rerender(<TripMap stops={one} />)

    expect(state(map).layers).toEqual([])
    expect(state(map).sources).toEqual([])
  })

  it('adds no layers for a route that resolves after its stops are gone', async () => {
    routes.enabled = true
    let resolve!: (value: Awaited<ReturnType<typeof computeRoute>>) => void
    vi.mocked(computeRoute).mockReturnValue(new Promise((done) => (resolve = done)))
    const { map, rerender } = await renderReady({ stops: two })
    expect(computeRoute).toHaveBeenCalledTimes(1)

    rerender(<TripMap stops={one} />)
    resolve({
      polyline: polyline.encode([[1, 2]]),
      distanceMeters: 1,
      duration: '1s',
    } as Awaited<ReturnType<typeof computeRoute>>)
    await new Promise((done) => setTimeout(done))

    expect(map.addLayer).not.toHaveBeenCalled()
  })
})

describe('TripMap route banner', () => {
  it('keeps the full text in the DOM and enables routes', async () => {
    const { getByText, getByRole } = await renderReady({ stops: two })
    expect(getByText(/Click below to enable route visualization\./)).toBeTruthy()
    fireEvent.click(getByRole('button', { name: 'Calculate Routes' }))
    expect(routes.enable).toHaveBeenCalledWith(true)
  })
})
