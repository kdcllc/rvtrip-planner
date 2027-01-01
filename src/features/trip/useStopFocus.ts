import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Trip, TripStop } from '../../domain/trip/types'
import type { MapBounds } from '../../services/campsiteSearch'
import { getRelevantStopIdForDate } from '../../domain/trip/date'
import type { TripFormRef } from './TripForm'

const getTodayKey = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export function useStopFocus(currentTrip: Trip | null | undefined, currentStops: TripStop[]) {
  const [selectedStopIds, setSelectedStopIds] = useState<Set<string>>(new Set())
  const [mapBounds, setMapBounds] = useState<MapBounds | undefined>()
  const [currentStopId, setCurrentStopId] = useState<string | null>(null)
  const [previewStopId, setPreviewStopId] = useState<string | null>(null)
  const [mapFocusRequest, setMapFocusRequest] = useState<{
    stopId: string
    nonce: number
  } | null>(null)
  const [todayKey, setTodayKey] = useState(getTodayKey)
  const tripFormRef = useRef<TripFormRef>(null)
  const lastAutoFocusSignatureRef = useRef('')

  useEffect(() => {
    const now = new Date()
    const msUntilMidnight =
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime()
    const timeout = setTimeout(() => setTodayKey(getTodayKey()), msUntilMidnight)
    return () => clearTimeout(timeout)
  }, [todayKey])

  const preferredStopId = useMemo(
    () => getRelevantStopIdForDate(currentStops, new Date()),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- todayKey is intentional: the memo reads new Date(), so it must recompute when the day rolls over
    [currentStops, todayKey]
  )
  const stopDateSignature = useMemo(() => {
    if (!currentTrip) {
      return ''
    }

    return `${currentTrip.id}|${currentStops
      .map((stop) => `${stop.id}:${stop.startDate}:${stop.endDate}`)
      .join('|')}`
  }, [currentStops, currentTrip])

  useEffect(() => {
    if (!currentTrip) {
      lastAutoFocusSignatureRef.current = ''
      if (currentStopId !== null) {
        setCurrentStopId(null)
      }
      return
    }

    const hasSelectedStop = currentStops.some((stop) => stop.id === currentStopId)
    const shouldRefreshFocus = lastAutoFocusSignatureRef.current !== stopDateSignature
    lastAutoFocusSignatureRef.current = stopDateSignature

    if (!preferredStopId) {
      if (!hasSelectedStop && currentStopId !== null) {
        setCurrentStopId(null)
      }
      return
    }

    if (shouldRefreshFocus || !hasSelectedStop || currentStopId === null) {
      if (currentStopId !== preferredStopId) {
        setCurrentStopId(preferredStopId)
      }
    }
  }, [currentStopId, currentStops, currentTrip, preferredStopId, stopDateSignature])

  const toggleStopSelection = useCallback((stopId: string) => {
    setSelectedStopIds((prev) => {
      const next = new Set(prev)
      if (next.has(stopId)) {
        next.delete(stopId)
      } else {
        next.add(stopId)
      }
      return next
    })
  }, [])

  const selectAllStops = useCallback(() => {
    setSelectedStopIds(new Set(currentStops.map((stop) => stop.id)))
  }, [currentStops])

  const clearStopSelection = useCallback(() => {
    setSelectedStopIds(new Set())
  }, [])

  const handleStopHover = useCallback((stopId: string | null) => {
    setCurrentStopId(stopId)
  }, [])

  const handleSelectStop = useCallback((stopId: string) => {
    setCurrentStopId(stopId)
    setPreviewStopId(null)
    setMapFocusRequest((previous) => ({
      stopId,
      nonce: (previous?.nonce ?? 0) + 1,
    }))
  }, [])

  const handleStopDoubleClick = useCallback((stopId: string) => {
    setCurrentStopId(stopId)
    // A hidden row cannot be scrolled to.
    tripFormRef.current?.closeCampgrounds?.()

    // Scroll the itinerary row into view
    // Use a specific selector to target the itinerary row, not the map marker
    const stopElement = document.querySelector(`.stop-item[data-stop-id="${stopId}"]`)
    if (stopElement) {
      setTimeout(() => {
        stopElement.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }, 0)
    }
  }, [])

  const handleAddStop = useCallback(() => {
    tripFormRef.current?.closeCampgrounds?.()
    tripFormRef.current?.openAddDrawer()
  }, [])

  const reset = useCallback(() => {
    setSelectedStopIds(new Set())
    setCurrentStopId(null)
  }, [])

  return {
    selectedStopIds,
    mapBounds,
    setMapBounds,
    currentStopId,
    previewStopId,
    setPreviewStopId,
    mapFocusRequest,
    tripFormRef,
    preferredStopId,
    stopDateSignature,
    toggleStopSelection,
    selectAllStops,
    clearStopSelection,
    handleStopHover,
    handleSelectStop,
    handleStopDoubleClick,
    handleAddStop,
    reset,
  }
}
