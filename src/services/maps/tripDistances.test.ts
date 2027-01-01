import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TripStop } from '../../domain/trip/types'

const computeRoute = vi.hoisted(() => vi.fn())
vi.mock('./routesService', () => ({ computeRoute }))

import { calculateTripDistances } from './tripDistances'

const stop = (id: string, lat?: number): TripStop => ({
  id,
  label: id,
  address: id,
  startDate: '',
  endDate: '',
  ...(lat === undefined ? {} : { location: { lat, lng: -100 } }),
})

const run = async (stops: TripStop[]) => {
  const result = calculateTripDistances(stops)
  await vi.runAllTimersAsync()
  return result
}

describe('calculateTripDistances', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    computeRoute.mockReset()
    computeRoute.mockImplementation(async ({ origin, destination }) => ({
      distanceMeters: destination.lat * 1000 + origin.lat,
      duration: '1s',
    }))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('returns the same stops without routing when fewer than two have a location', async () => {
    const stops = [stop('a', 1), stop('b')]
    expect(await run(stops)).toBe(stops)
    expect(computeRoute).not.toHaveBeenCalled()
  })

  it('sets each distance from the previous located stop, skipping unlocated ones', async () => {
    const stops = [stop('a', 1), stop('b'), stop('c', 3), stop('d', 4)]
    const result = await run(stops)
    expect(result.map((s) => s.distanceFromPreviousMeters)).toEqual([
      undefined,
      undefined,
      3001,
      4003,
    ])
    expect(computeRoute.mock.calls[0][0]).toEqual({
      origin: stops[0].location,
      destination: stops[2].location,
      avoidTolls: false,
      avoidHighways: false,
      avoidFerries: false,
    })
    expect(stops[2]).not.toHaveProperty('distanceFromPreviousMeters')
  })

  it('stores the route duration in seconds with the distance', async () => {
    computeRoute.mockResolvedValue({ distanceMeters: 5, duration: '9600s' })
    const result = await run([stop('a', 1), stop('b', 2)])
    expect(result[1].durationFromPreviousSeconds).toBe(9600)
  })

  it.each(['soon', '', undefined])(
    'drops an old duration when the route duration is %j',
    async (duration) => {
      computeRoute.mockResolvedValue({ distanceMeters: 5, duration })
      const stale = { ...stop('b', 2), durationFromPreviousSeconds: 111 }
      const result = await run([stop('a', 1), stale])
      expect(result[1].distanceFromPreviousMeters).toBe(5)
      expect(result[1]).toHaveProperty('durationFromPreviousSeconds', undefined)
    },
  )

  it('keeps the other distances when one route fails', async () => {
    computeRoute.mockRejectedValueOnce(new Error('no route'))
    const result = await run([stop('a', 1), stop('b', 2), stop('c', 3)])
    expect(result.map((s) => s.distanceFromPreviousMeters)).toEqual([undefined, undefined, 3002])
  })

  it('routes two at a time with a pause between batches', async () => {
    const result = calculateTripDistances([1, 2, 3, 4].map((n) => stop(`s${n}`, n)))
    await vi.advanceTimersByTimeAsync(499)
    expect(computeRoute).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(computeRoute).toHaveBeenCalledTimes(3)
    await result
  })
})
