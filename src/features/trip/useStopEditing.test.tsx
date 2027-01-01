import { act, renderHook, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TripStop, TripsState } from '../../domain/trip/types'
import { geocodeAddress } from '../../services/geocoding/geocodingService'
import { computeRoute } from '../../services/maps/routesService'
import { useStopEditing } from './useStopEditing'

vi.mock('../../services/geocoding/geocodingService', () => ({ geocodeAddress: vi.fn() }))
vi.mock('../../services/maps/openSourceRouting', () => ({
  createOpenSourceRoutingProvider: vi.fn(() => ({ id: 'fake' })),
}))
vi.mock('../../services/maps/routesService', () => ({
  setRoutingProvider: vi.fn(),
  computeRoute: vi.fn(),
}))

const stop = (id: string, over: Partial<TripStop> = {}) =>
  ({
    id, label: id, address: `${id} street`, location: { lat: 1, lng: 2 },
    startDate: '2026-06-01', endDate: '2026-06-02', status: 'ready', ...over,
  }) as TripStop

const setup = (stops: TripStop[], backfill?: boolean) => {
  const initial = {
    currentTripId: 't1',
    trips: [{ id: 't1', name: 'T', stops, updatedAt: 'old' }],
  } as unknown as TripsState
  const clearStop = vi.fn()
  const view = renderHook(() => {
    const [state, setTripsState] = useState(initial)
    const currentTrip = state.trips[0]
    const editing = useStopEditing({
      currentTrip, currentStops: currentTrip.stops, setTripsState, clearStop, backfill,
    })
    return { state, ...editing }
  })
  const current = () => view.result.current.state.trips[0]
  return { ...view, clearStop, current, ids: () => current().stops.map((s) => s.id) }
}

beforeEach(() => {
  localStorage.clear()
  vi.mocked(geocodeAddress).mockReset()
  vi.mocked(computeRoute).mockReset()
})

describe('useStopEditing', () => {
  it('adds a stop in date order, keeping the starting point first', () => {
    const view = setup([
      stop('home', { label: 'Starting point', startDate: '2026-07-01' }),
      stop('late', { startDate: '2026-06-20' }),
    ])
    act(() => view.result.current.addStop(stop('early', { startDate: '2026-06-05' })))
    expect(view.ids()).toEqual(['home', 'early', 'late'])
    expect(view.current().updatedAt).not.toBe('old')
  })

  it('updates only the targeted stop', () => {
    const view = setup([stop('a'), stop('b')])
    act(() => view.result.current.updateStop('b', { nightlyCost: 55 }))
    expect(view.current().stops.map((s) => s.nightlyCost)).toEqual([undefined, 55])
  })

  it('removes a stop and clears its weather', () => {
    const view = setup([stop('a'), stop('b')])
    act(() => view.result.current.removeStop('a'))
    expect(view.ids()).toEqual(['b'])
    expect(view.clearStop).toHaveBeenCalledWith('a')
  })

  it('reorders stops and ignores moves past either end', () => {
    const view = setup([stop('a'), stop('b')])
    act(() => view.result.current.reorderStops('b', 'up'))
    expect(view.ids()).toEqual(['b', 'a'])
    act(() => view.result.current.reorderStops('b', 'up'))
    act(() => view.result.current.reorderStops('a', 'down'))
    expect(view.ids()).toEqual(['b', 'a'])
  })

  it('never moves a stop above the starting point', () => {
    const view = setup([stop('home', { label: 'Starting point' }), stop('a')])
    act(() => view.result.current.reorderStops('a', 'up'))
    act(() => view.result.current.reorderStops('home', 'down'))
    expect(view.ids()).toEqual(['home', 'a'])
  })

  it('requests geocoding for a stop without a location and marks it in progress', async () => {
    vi.mocked(geocodeAddress).mockReturnValue(new Promise(() => {}))
    const view = setup([stop('a', { location: undefined, status: 'idle' })])
    await waitFor(() => expect(view.current().stops[0].status).toBe('geocoding'))
    expect(geocodeAddress).toHaveBeenCalledWith('a street')
  })

  it('applies a geocode result: the stop gets its location and becomes ready', async () => {
    vi.mocked(geocodeAddress).mockResolvedValue({ location: { lat: 40, lng: -105 } } as never)
    const view = setup([stop('a', { location: undefined, status: 'idle' })])
    await waitFor(() => expect(view.current().stops[0].status).toBe('ready'))
    expect(view.current().stops[0].location).toEqual({ lat: 40, lng: -105 })
  })

  it('marks a stop as error when the address is not found', async () => {
    vi.mocked(geocodeAddress).mockResolvedValue(null as never)
    const view = setup([stop('a', { location: undefined, status: 'idle' })])
    await waitFor(() => expect(view.current().stops[0].status).toBe('error'))
    expect(view.current().stops[0].location).toBeUndefined()
  })

  it('leaves a manual entry idle (not error) without coordinates and does not retry it', async () => {
    vi.mocked(geocodeAddress).mockResolvedValue(null as never)
    const view = setup([stop('m', { location: undefined, status: 'idle', manualEntry: true })])
    await waitFor(() => expect(view.current().stops[0].status).toBe('idle'))
    await new Promise((r) => setTimeout(r, 20))
    expect(geocodeAddress).toHaveBeenCalledTimes(1)
  })

  it('drops a result for an address edited mid-geocode and geocodes the new address', async () => {
    let resolveOld: (v: unknown) => void = () => {}
    vi.mocked(geocodeAddress).mockImplementation((address: string) =>
      address === 'a street'
        ? (new Promise((r) => (resolveOld = r)) as never)
        : (Promise.resolve({ location: { lat: 7, lng: 8 } }) as never),
    )
    const view = setup([stop('a', { location: undefined, status: 'idle' })])
    await waitFor(() => expect(view.current().stops[0].status).toBe('geocoding'))
    act(() => view.result.current.updateStop('a', { address: 'new street' }))
    await act(async () => resolveOld({ location: { lat: 1, lng: 1 } }))
    await waitFor(() => expect(view.current().stops[0].location).toEqual({ lat: 7, lng: 8 }))
    expect(view.current().stops[0].status).toBe('ready')
    expect(geocodeAddress).toHaveBeenLastCalledWith('new street')
  })

  it('writes route distances into the trip when routes are enabled', async () => {
    localStorage.setItem('routesEnabled', 'true')
    vi.mocked(computeRoute).mockResolvedValue({
      polyline: '', distanceMeters: 4200, duration: '60s',
    })
    const view = setup([stop('a'), stop('b', { location: { lat: 3, lng: 4 } })])
    await waitFor(() =>
      expect(view.current().stops[1].distanceFromPreviousMeters).toBe(4200),
    )
  })

  it('stores the measured duration, including on a leg whose distance is unchanged', async () => {
    localStorage.setItem('routesEnabled', 'true')
    vi.mocked(computeRoute).mockResolvedValue({ distanceMeters: 4200, duration: '9600s', polyline: '' })
    const view = setup([
      stop('a'),
      stop('b', { location: { lat: 3, lng: 4 }, distanceFromPreviousMeters: 4200 }),
      stop('c', { location: { lat: 5, lng: 6 } }),
    ])
    await waitFor(() =>
      expect(view.current().stops.map((s) => s.durationFromPreviousSeconds)).toEqual(
        [undefined, 9600, 9600],
      ),
    )
  })

  it('remeasures both legs of a moved stop instead of keeping stale distances', async () => {
    localStorage.setItem('routesEnabled', 'true')
    vi.mocked(computeRoute).mockImplementation(async ({ destination }) => ({
      polyline: '', distanceMeters: destination.lat * 100, duration: '60s',
    }))
    const view = setup([
      stop('a'),
      stop('b', { location: { lat: 3, lng: 4 }, distanceFromPreviousMeters: 111 }),
      stop('c', { location: { lat: 5, lng: 6 }, distanceFromPreviousMeters: 222 }),
    ])
    act(() => view.result.current.updateStop('b', { address: 'new', location: { lat: 9, lng: 9 } }))
    await waitFor(() =>
      expect(view.current().stops.map((s) => s.distanceFromPreviousMeters)).toEqual(
        [undefined, 900, 500],
      ),
    )
  })

  it('discards a measurement for a stop moved while it was being measured', async () => {
    localStorage.setItem('routesEnabled', 'true')
    let resolveOld: () => void = () => {}
    vi.mocked(computeRoute).mockImplementation(({ destination }) => {
      const route = { polyline: '', distanceMeters: destination.lat * 100, duration: '60s' }
      return destination.lat === 3
        ? new Promise((r) => (resolveOld = () => r(route)))
        : Promise.resolve(route)
    })
    const view = setup([stop('a'), stop('b', { location: { lat: 3, lng: 4 } })])
    await waitFor(() => expect(computeRoute).toHaveBeenCalledTimes(1))
    act(() => view.result.current.updateStop('b', { location: { lat: 9, lng: 9 } }))
    await act(async () => resolveOld())
    await waitFor(() => expect(view.current().stops[1].distanceFromPreviousMeters).toBe(900))
    expect(view.current().stops[1].location).toEqual({ lat: 9, lng: 9 })
  })

  it('neither measures nor touches a trip whose legs all have distances', async () => {
    localStorage.setItem('routesEnabled', 'true')
    const view = setup([stop('a'), stop('b', { distanceFromPreviousMeters: 4200 })])
    await act(async () => {})
    expect(computeRoute).not.toHaveBeenCalled()
    expect(view.current().updatedAt).toBe('old')
  })

  describe('leg durations', () => {
    const leg = (id: string, n: number) =>
      stop(id, {
        location: { lat: n, lng: n },
        distanceFromPreviousMeters: n * 10,
        durationFromPreviousSeconds: n * 100,
      })
    const legs = () => [leg('a', 1), leg('b', 2), leg('c', 3), leg('d', 4)]
    const metrics = (view: ReturnType<typeof setup>) =>
      view.current().stops.map((s) => [s.distanceFromPreviousMeters, s.durationFromPreviousSeconds])
    const cleared = [undefined, undefined]

    it('clears both metrics of the stop after a removed one', () => {
      const view = setup(legs(), false)
      act(() => view.result.current.removeStop('b'))
      expect(metrics(view)).toEqual([[10, 100], cleared, [40, 400]])
    })

    it('clears both metrics of every leg changed by a reorder', () => {
      const view = setup(legs(), false)
      act(() => view.result.current.reorderStops('c', 'up'))
      expect(metrics(view)).toEqual([[10, 100], cleared, cleared, cleared])
    })

    it('clears both metrics on both sides of a moved stop', () => {
      const view = setup(legs(), false)
      act(() => view.result.current.updateStop('b', { location: { lat: 9, lng: 9 } }))
      expect(metrics(view)).toEqual([[10, 100], cleared, cleared, [40, 400]])
    })
  })

  describe('neighbour distances', () => {
    const at = (id: string, n: number, over: Partial<TripStop> = {}) =>
      stop(id, {
        location: { lat: n, lng: n },
        startDate: `2026-06-0${n}`,
        distanceFromPreviousMeters: n * 10,
        ...over,
      })
    const distances = (view: ReturnType<typeof setup>) =>
      view.current().stops.map((s) => s.distanceFromPreviousMeters)

    it('clears only the stop after a removed one', () => {
      const view = setup([at('a', 1), at('b', 2), at('c', 3), at('d', 4)])
      act(() => view.result.current.removeStop('b'))
      expect(distances(view)).toEqual([10, undefined, 40])
    })

    it('clears every stop whose previous stop changed on reorder', () => {
      const view = setup([at('a', 1), at('b', 2), at('c', 3), at('d', 4), at('e', 5)])
      act(() => view.result.current.reorderStops('c', 'up'))
      expect(distances(view)).toEqual([10, undefined, undefined, undefined, 50])
    })

    it('clears the stop that now follows an added one', () => {
      const view = setup([at('a', 1), at('c', 3), at('d', 4)])
      act(() =>
        view.result.current.addStop(at('b', 2, { distanceFromPreviousMeters: undefined })),
      )
      expect(distances(view)).toEqual([10, undefined, undefined, 40])
    })

    it('clears the following stop when an added stop is first geocoded', () => {
      const view = setup(
        [at('a', 1), at('b', 2, { location: undefined, distanceFromPreviousMeters: undefined }), at('c', 3)],
        false,
      )
      act(() => view.result.current.updateStop('b', { location: { lat: 2, lng: 2 } }))
      expect(distances(view)).toEqual([10, undefined, undefined])
    })
  })

  it('neither geocodes nor measures when backfill is off', async () => {
    localStorage.setItem('routesEnabled', 'true')
    const view = setup(
      [stop('a'), stop('b'), stop('c', { location: undefined, status: 'idle' })],
      false,
    )
    await act(async () => {})
    expect(geocodeAddress).not.toHaveBeenCalled()
    expect(computeRoute).not.toHaveBeenCalled()
    expect(view.current().updatedAt).toBe('old')
    act(() => view.result.current.removeStop('a'))
    expect(view.ids()).toEqual(['b', 'c'])
  })
})
