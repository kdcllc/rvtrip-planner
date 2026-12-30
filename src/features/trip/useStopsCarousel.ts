import { useEffect, useRef } from 'react'
import type { TripStop } from '../../domain/trip/types'
import { scrollCarouselToStop } from './carouselScroll'

type StopsCarouselInput = {
  stops: TripStop[]
  autoFocusStopId?: string | null
  autoFocusKey?: string
  onCurrentStopChange?: (stopId: string | null) => void
  onSelectStop?: (stopId: string) => void
}

export function useStopsCarousel({
  stops,
  autoFocusStopId,
  autoFocusKey,
  onCurrentStopChange,
  onSelectStop,
}: StopsCarouselInput) {
  const carouselRef = useRef<HTMLDivElement | null>(null)
  const programmaticScrollRef = useRef(false)
  const scrollDebounceRef = useRef<number | null>(null)
  const releaseProgrammaticScrollRef = useRef<(() => void) | null>(null)
  const programmaticScrollTimeoutRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (programmaticScrollTimeoutRef.current !== null) {
        window.clearTimeout(programmaticScrollTimeoutRef.current)
        programmaticScrollTimeoutRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (!carouselRef.current || !autoFocusStopId) {
      return
    }

    const carousel = carouselRef.current
    const stopId = autoFocusStopId

    if (!carousel.querySelector(`.stop-item[data-stop-id="${stopId}"]`)) {
      return
    }

    window.requestAnimationFrame(() => {
      scrollCarouselToStop(carousel, stopId)
    })
  }, [autoFocusKey, autoFocusStopId])

  const scrollStopsCarousel = (direction: 'left' | 'right') => {
    const container = carouselRef.current
    if (!container) {
      return
    }

    const firstCard = container.querySelector<HTMLElement>('.stop-item')
    if (!firstCard) {
      return
    }

    // Scroll by one card width plus gap (12px) to show next card
    const cardWidth = firstCard.offsetWidth
    const gap = 12
    const scrollStep = cardWidth + gap
    const multiplier = direction === 'left' ? -1 : 1

    container.scrollBy({
      left: scrollStep * multiplier,
      behavior: 'smooth',
    })
  }

  // Track which stop is currently visible in the carousel and update timeline highlighting
  useEffect(() => {
    if (!carouselRef?.current || !onCurrentStopChange) return

    const carousel = carouselRef.current
    const handleStopChange = onCurrentStopChange // Capture in local variable

    const updateVisibleStop = () => {
      if (programmaticScrollRef.current) return
      const stopElements = carousel.querySelectorAll<HTMLElement>('.stop-item')
      if (stopElements.length === 0) return

      // Find the stop that's most centered in the viewport
      const carouselCenter = carousel.scrollLeft + carousel.clientWidth / 2
      
      // Use Array.from to avoid forEach type inference issues
      const stopArray = Array.from(stopElements)
      let closestStop: HTMLElement | null = null
      let closestDistance = Infinity

      for (const stopElement of stopArray) {
        const stopCenter = stopElement.offsetLeft + stopElement.offsetWidth / 2
        const distance = Math.abs(stopCenter - carouselCenter)
        if (distance < closestDistance) {
          closestDistance = distance
          closestStop = stopElement
        }
      }

      // Extract and use the stop ID if found
      if (closestStop) {
        const stopId = closestStop.getAttribute('data-stop-id')
        if (stopId) {
          handleStopChange(stopId)
        }
      }
    }

    // Update on scroll with debouncing for performance
    const clearScrollDebounce = () => {
      if (scrollDebounceRef.current !== null) {
        window.clearTimeout(scrollDebounceRef.current)
        scrollDebounceRef.current = null
      }
    }
    const handleScroll = () => {
      if (programmaticScrollRef.current) return
      clearScrollDebounce()
      scrollDebounceRef.current = window.setTimeout(updateVisibleStop, 50)
    }
    const release = () => {
      programmaticScrollRef.current = false
      if (programmaticScrollTimeoutRef.current !== null) {
        window.clearTimeout(programmaticScrollTimeoutRef.current)
        programmaticScrollTimeoutRef.current = null
      }
      clearScrollDebounce()
    }
    releaseProgrammaticScrollRef.current = release

    carousel.addEventListener('scroll', handleScroll)
    carousel.addEventListener('scrollend', release)
    // Initial update
    updateVisibleStop()

    return () => {
      carousel.removeEventListener('scroll', handleScroll)
      carousel.removeEventListener('scrollend', release)
      clearScrollDebounce()
      releaseProgrammaticScrollRef.current = null
    }
  }, [stops.length, onCurrentStopChange])

  // Timeline stop click handler - scrolls carousel sideways only and selects the stop
  const handleTimelineStopClick = (stopId: string) => {
    if (carouselRef.current) {
      if (onCurrentStopChange) {
        programmaticScrollRef.current = true
        if (programmaticScrollTimeoutRef.current !== null) {
          window.clearTimeout(programmaticScrollTimeoutRef.current)
        }
        programmaticScrollTimeoutRef.current = window.setTimeout(() => {
          releaseProgrammaticScrollRef.current?.()
        }, 700)
      }
      scrollCarouselToStop(carouselRef.current, stopId)
    }
    onCurrentStopChange?.(stopId)
    onSelectStop?.(stopId)
  }

  // Timeline details handler - jumps the page to the stop's card
  const handleTimelineStopDetails = (stopId: string) => {
    const stopElement = carouselRef.current?.querySelector(
      `.stop-item[data-stop-id="${stopId}"]`
    )
    if (stopElement) {
      const reduceMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      stopElement.scrollIntoView({
        behavior: reduceMotion ? 'auto' : 'smooth',
        block: 'nearest',
        inline: 'center',
      })
    }
    onCurrentStopChange?.(stopId)
  }

  return {
    carouselRef,
    scrollStopsCarousel,
    handleTimelineStopClick,
    handleTimelineStopDetails,
  }
}
