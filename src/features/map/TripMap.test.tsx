// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TripStop } from '../../domain/trip/types'
import { TripMap } from './TripMap'

const maps = vi.hoisted(() => [] as Array<Record<string, ReturnType<typeof vi.fn>>>)
const view = vi.hoisted(() => ({ point: { x: 400, y: 300 } }))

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
    getLayer = vi.fn()
    getSource = vi.fn()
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
