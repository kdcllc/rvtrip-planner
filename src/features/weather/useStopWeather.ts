import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TripStop } from '../../domain/trip/types'
import type { StopForecast } from '../../domain/weather/types'
import {
  fetchStopForecast,
  makeForecastCacheKey,
} from '../../services/weather/weatherService'

export function useStopWeather(currentStops: TripStop[]) {
  const [weatherByStopId, setWeatherByStopId] = useState<
    Record<string, StopForecast>
  >({})
  const [weatherErrors, setWeatherErrors] = useState<Record<string, string>>({})
  const weatherInFlight = useRef<Set<string>>(new Set())

  const clearStop = useCallback((stopId: string) => {
    setWeatherByStopId((prev) => {
      const next = { ...prev }
      delete next[stopId]
      return next
    })
    setWeatherErrors((prev) => {
      const next = { ...prev }
      delete next[stopId]
      return next
    })
  }, [])

  const reset = useCallback(() => {
    setWeatherByStopId({})
    setWeatherErrors({})
  }, [])

  const forecastCandidates = useMemo(() => {
    // Include stops with location that have date range
    // This will also include manual addresses once they're geocoded
    return currentStops
      .filter((stop) => stop.location && stop.startDate && stop.endDate)
      .map((stop) => ({
        stop,
        cacheKey: makeForecastCacheKey(stop),
      }))
      .filter(({ cacheKey }) => cacheKey)
  }, [currentStops])

  useEffect(() => {
    const stopIds = new Set(currentStops.map((stop) => stop.id))
    // eslint-disable-next-line react-hooks/set-state-in-effect -- prunes forecasts of removed stops; moved unchanged from Planner, where the compiler lint did not analyse it
    setWeatherByStopId((prev) => {
      const next: Record<string, StopForecast> = {}
      for (const [stopId, forecast] of Object.entries(prev)) {
        if (stopIds.has(stopId)) {
          next[stopId] = forecast
        }
      }
      return next
    })
  }, [currentStops])

  useEffect(() => {
    forecastCandidates.forEach(({ stop, cacheKey }) => {
      const currentForecast = weatherByStopId[stop.id]
      const needsFetch =
        !currentForecast || currentForecast.cacheKey !== cacheKey

      if (!needsFetch || weatherInFlight.current.has(stop.id)) {
        return
      }

      weatherInFlight.current.add(stop.id)
      fetchStopForecast(stop)
        .then((forecast) => {
          setWeatherByStopId((prev) => ({
            ...prev,
            [stop.id]: forecast,
          }))
          setWeatherErrors((prev) => {
            const next = { ...prev }
            delete next[stop.id]
            return next
          })
        })
        .catch((error) => {
          setWeatherErrors((prev) => ({
            ...prev,
            [stop.id]:
              error instanceof Error ? error.message : 'Weather lookup failed',
          }))
        })
        .finally(() => {
          weatherInFlight.current.delete(stop.id)
        })
    })
  }, [forecastCandidates, weatherByStopId])

  return { weatherByStopId, weatherErrors, clearStop, reset }
}
