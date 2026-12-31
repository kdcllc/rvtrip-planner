import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TripStop } from '../../domain/trip/types'
import type { StopForecast } from '../../domain/weather/types'
import { fetchStopForecast } from '../../services/weather/weatherService'
import { useStopWeather } from './useStopWeather'

vi.mock('../../services/weather/weatherService', () => ({
  makeForecastCacheKey: (s: TripStop) => `${s.id}|${s.startDate}`,
  fetchStopForecast: vi.fn(),
}))

const stop = (id: string, over: Partial<TripStop> = {}) =>
  ({
    id, location: { lat: 1, lng: 2 }, startDate: '2026-06-01', endDate: '2026-06-02', ...over,
  }) as TripStop

const forecast = (s: TripStop) =>
  ({ stopId: s.id, cacheKey: `${s.id}|${s.startDate}`, days: [] }) as unknown as StopForecast

const BOTH = [stop('a'), stop('b')]

beforeEach(() => {
  vi.mocked(fetchStopForecast).mockReset()
  vi.mocked(fetchStopForecast).mockImplementation(async (s) => forecast(s))
})

const loaded = async (stops = BOTH) => {
  const view = renderHook(({ s }) => useStopWeather(s), { initialProps: { s: stops } })
  await waitFor(() =>
    expect(Object.keys(view.result.current.weatherByStopId).sort()).toEqual(['a', 'b']),
  )
  return view
}

describe('useStopWeather', () => {
  it('fetches forecasts only for stops with a location and dates', async () => {
    const stops = [...BOTH, stop('c', { location: undefined }), stop('d', { endDate: '' })]
    const { result } = await loaded(stops)
    expect(result.current.weatherByStopId.a.cacheKey).toBe('a|2026-06-01')
    expect(vi.mocked(fetchStopForecast).mock.calls.map(([s]) => s.id)).toEqual(['a', 'b'])
  })

  it('records the error message for a failed forecast', async () => {
    vi.mocked(fetchStopForecast).mockRejectedValueOnce(new Error('NOAA down'))
    const stops = [stop('a')]
    const { result } = renderHook(() => useStopWeather(stops))
    await waitFor(() => expect(result.current.weatherErrors).toEqual({ a: 'NOAA down' }))
    expect(result.current.weatherByStopId).toEqual({})
  })

  it('uses a default message for a non-Error rejection', async () => {
    vi.mocked(fetchStopForecast).mockRejectedValueOnce('nope')
    const stops = [stop('a')]
    const { result } = renderHook(() => useStopWeather(stops))
    await waitFor(() =>
      expect(result.current.weatherErrors).toEqual({ a: 'Weather lookup failed' }),
    )
  })

  it('clearStop removes that entry, which is then refetched', async () => {
    const { result } = await loaded()
    vi.mocked(fetchStopForecast).mockReturnValue(new Promise(() => {}))
    act(() => result.current.clearStop('a'))
    expect(Object.keys(result.current.weatherByStopId)).toEqual(['b'])
  })

  it('reset removes every entry', async () => {
    const { result } = await loaded()
    vi.mocked(fetchStopForecast).mockReturnValue(new Promise(() => {}))
    act(() => result.current.reset())
    expect(result.current.weatherByStopId).toEqual({})
    expect(result.current.weatherErrors).toEqual({})
  })

  const failedThenPending = async () => {
    vi.mocked(fetchStopForecast).mockRejectedValueOnce(new Error('NOAA down'))
    vi.mocked(fetchStopForecast).mockReturnValue(new Promise(() => {}))
    const stops = [stop('a')]
    const view = renderHook(() => useStopWeather(stops))
    await waitFor(() => expect(view.result.current.weatherErrors).toEqual({ a: 'NOAA down' }))
    return view
  }

  it('clearStop removes the error entry of a failed stop', async () => {
    const { result } = await failedThenPending()
    act(() => result.current.clearStop('a'))
    expect(result.current.weatherErrors).toEqual({})
  })

  it('reset removes error entries', async () => {
    const { result } = await failedThenPending()
    act(() => result.current.reset())
    expect(result.current.weatherErrors).toEqual({})
  })

  it('fetches again after reset', async () => {
    const { result } = await failedThenPending()
    expect(fetchStopForecast).toHaveBeenCalledTimes(1)
    act(() => result.current.reset())
    await waitFor(() => expect(fetchStopForecast).toHaveBeenCalledTimes(2))
  })

  it('prunes forecasts of removed stops', async () => {
    const view = await loaded()
    view.rerender({ s: [BOTH[1]] })
    await waitFor(() =>
      expect(Object.keys(view.result.current.weatherByStopId)).toEqual(['b']),
    )
  })
})
