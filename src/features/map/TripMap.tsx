import { useEffect, useId, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import './TripMap.css'
import polyline from '@mapbox/polyline'
import type { TripStop } from '../../domain/trip/types'
import type { MapBounds } from '../../services/campsiteSearch'
import { formatDistance, formatDuration } from '../../domain/trip/distance'
import { computeRoute } from '../../services/maps/routesService'
import { useRoutesEnabled } from '../../hooks/useRoutesEnabled'
import {
  OSM_STYLE,
  createStopMarkerElement,
  createRouteLabelElement,
  formatDurationForLabel,
} from '../../services/maps/mapUtils'
import { buildStopPopupContent } from './stopPopupContent'
import { mapSummary } from './mapSummary'
import type { Campground } from '@contract/campground'
import {
  CAMPGROUND_HIT_LAYER_ID,
  CAMPGROUND_LAYER_ID,
  CAMPGROUND_SOURCE_ID,
  removeCampgrounds,
  showCampgrounds,
} from './campgroundLayer'
import { MEDIA } from '../../config/layout'
import type { TripMapLayoutProps } from '../trip/layoutTypes'

type TripMapProps = TripMapLayoutProps & {
  stops: TripStop[]
  onBoundsChange?: (bounds: MapBounds) => void
  onStopHover?: (stopId: string | null) => void
  onStopDoubleClick?: (stopId: string) => void
  highlightStopId?: string | null
  focusRequest?: { stopId: string; nonce: number } | null
  campgrounds?: Campground[]
  selectedCampgroundId?: string | null
  onCampgroundSelect?: (id: string) => void
  /** Location of the searched stop; fitted together with the campgrounds. */
  campgroundCenter?: { lat: number; lng: number } | null
}

const DEFAULT_CENTER: [number, number] = [-115.1398, 36.1699]
const DEFAULT_FIT_PADDING = 60
const CAMPGROUND_FIT_MAX_ZOOM = 13
const NO_CAMPGROUNDS: Campground[] = []
// The OSM tiles are light in both themes, so the route line is fixed, not themed.
// WCAG contrast of #0f766e: land #f2efe9 4.77:1, water #aad3df 3.41:1, white
// (roads and the casing under the line) 5.47:1.
const ROUTE_COLOR = '#0f766e'
const ROUTE_CASING_COLOR = '#ffffff'
const ROUTE_WIDTH = 3

// Shifts a camera target to the centre of the unpadded area. An offset, unlike
// easeTo's padding option, does not stick to the map and stack with fitBounds.
const paddingOffset = (
  padding: NonNullable<TripMapLayoutProps['padding']>
): [number, number] => [
  (padding.left - padding.right) / 2,
  (padding.top - padding.bottom) / 2,
]

// Puts the located stops inside the unpadded area.
const fitStops = (
  map: maplibregl.Map,
  stops: TripStop[],
  padding: TripMapLayoutProps['padding']
) => {
  const points = stops.flatMap((stop): [number, number][] =>
    stop.location ? [[stop.location.lng, stop.location.lat]] : []
  )
  if (points.length === 1) {
    const [center] = points
    if (padding) {
      map.easeTo({ center, zoom: 8, offset: paddingOffset(padding), duration: 0 })
    } else {
      map.setCenter(center)
      map.setZoom(8)
    }
  } else if (points.length > 1) {
    const bounds = new maplibregl.LngLatBounds()
    points.forEach((point) => bounds.extend(point))
    map.fitBounds(bounds, { padding: padding ?? DEFAULT_FIT_PADDING, duration: 0 })
  }
}

// Eases to a point only if it is outside the visible area; the zoom does not change.
const easeIfHidden = (
  map: maplibregl.Map,
  location: { lat: number; lng: number },
  inset: TripMapLayoutProps['padding']
) => {
  if (inset) {
    // Visible means inside the area that no overlay covers.
    const { x, y } = map.project([location.lng, location.lat])
    const { clientWidth, clientHeight } = map.getContainer()
    if (
      x >= inset.left &&
      x <= clientWidth - inset.right &&
      y >= inset.top &&
      y <= clientHeight - inset.bottom
    ) {
      return
    }
  } else if (map.getBounds().contains([location.lng, location.lat])) {
    return
  }

  const reduceMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia(MEDIA.reducedMotion).matches
  map.easeTo({
    center: [location.lng, location.lat],
    offset: inset ? paddingOffset(inset) : [0, 0],
    duration: reduceMotion ? 0 : 600,
  })
}

export const TripMap = ({
  stops,
  onBoundsChange,
  onStopHover,
  onStopDoubleClick,
  highlightStopId = null,
  focusRequest = null,
  padding,
  campgrounds = NO_CAMPGROUNDS,
  selectedCampgroundId = null,
  onCampgroundSelect,
  campgroundCenter = null,
}: TripMapProps) => {
  const summaryId = useId()
  const paddingRef = useRef(padding)
  const userMovedRef = useRef(false)
  const [routesEnabled, setRoutesEnabled] = useRoutesEnabled()
  const mapRef = useRef<maplibregl.Map | null>(null)
  const mapContainerRef = useRef<HTMLDivElement | null>(null)
  const markersRef = useRef<maplibregl.Marker[]>([])
  const routeLabelsRef = useRef<maplibregl.Marker[]>([])
  const routeLayerIdsRef = useRef<string[]>([])
  const routeSourceIdsRef = useRef<string[]>([])
  const popupRef = useRef<maplibregl.Popup | null>(null)
  const popupCleanupRef = useRef<(() => void) | null>(null)
  const popupCloseTimeoutRef = useRef<number | null>(null)
  const markerHoveringRef = useRef(false)
  const popupHoveringRef = useRef(false)
  const routeCalculationInFlight = useRef(false)
  const markerElementsRef = useRef<Map<string, HTMLElement>>(new Map())
  const highlightStopIdRef = useRef<string | null>(highlightStopId)
  const stopsRef = useRef<TripStop[]>(stops)
  const lastFocusNonceRef = useRef<number | null>(null)
  const hasCampgrounds = campgrounds.length > 0
  const campgroundsRef = useRef(campgrounds)
  const onCampgroundSelectRef = useRef(onCampgroundSelect)
  const [mapReady, setMapReady] = useState(false)
  const [mapError, setMapError] = useState<string | null>(null)

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) {
      return
    }

    let resizeObserver: ResizeObserver | undefined

    try {
      const map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: OSM_STYLE,
        center: DEFAULT_CENTER,
        zoom: 5,
      })

      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')

      map.on('load', () => {
        // On mobile the expanded attribution would cover pins; MapLibre opens it by default.
        if (window.matchMedia?.(MEDIA.mobile).matches) {
          const attribution = mapContainerRef.current?.querySelector('.maplibregl-ctrl-attrib')
          attribution?.classList.remove('maplibregl-compact-show')
          attribution?.removeAttribute('open')
        }
        setMapReady(true)
      })

      // Only the user's own gestures and controls carry originalEvent.
      map.on('movestart', (event) => {
        if (event?.originalEvent) userMovedRef.current = true
      })

      map.on('error', () => {
        setMapError('Map failed to load.')
      })

      mapRef.current = map

      // The sidebar or sheet can change the container size without a window resize.
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => map.resize())
        resizeObserver.observe(mapContainerRef.current)
      }
    } catch (error) {
      console.error('Error creating MapLibre map:', error)
      setMapError('Map failed to initialize.')
    }

    return () => {
      resizeObserver?.disconnect()
      if (popupCloseTimeoutRef.current !== null) {
        window.clearTimeout(popupCloseTimeoutRef.current)
      }
      popupCleanupRef.current?.()
      mapRef.current?.remove()
      mapRef.current = null
      setMapReady(false)
    }
  }, [])

  useEffect(() => {
    highlightStopIdRef.current = highlightStopId
  }, [highlightStopId])

  useEffect(() => {
    stopsRef.current = stops
  }, [stops])

  // A ref, so a new padding object does not rebuild markers and routes.
  useEffect(() => {
    paddingRef.current = padding
  }, [padding])

  // Declared before the fitting effects, which read these in the same commit.
  useEffect(() => {
    campgroundsRef.current = campgrounds
    onCampgroundSelectRef.current = onCampgroundSelect
  }, [campgrounds, onCampgroundSelect])

  // When the covered area changes (the mobile sheet moved), fit the stops again,
  // unless the user has moved the map since the last fit.
  const fittedBottomRef = useRef(padding?.bottom)
  useEffect(() => {
    if (fittedBottomRef.current === padding?.bottom) return
    fittedBottomRef.current = padding?.bottom
    // Shown campgrounds are fitted instead, further down.
    if (campgroundsRef.current.length > 0) return
    if (mapReady && mapRef.current && !userMovedRef.current) fitStops(mapRef.current, stopsRef.current, padding)
  }, [mapReady, padding])

  useEffect(() => {
    if (!mapReady || !mapRef.current) {
      return
    }

    const map = mapRef.current
    const validStops = stops.filter((stop) => stop.location)
    // A route still being computed for old stops must not add layers afterwards.
    let cancelled = false

    const clearPopupCloseTimeout = () => {
      if (popupCloseTimeoutRef.current !== null) {
        window.clearTimeout(popupCloseTimeoutRef.current)
        popupCloseTimeoutRef.current = null
      }
    }

    const removePopup = () => {
      clearPopupCloseTimeout()
      popupCleanupRef.current?.()
      popupCleanupRef.current = null
      popupRef.current?.remove()
      popupHoveringRef.current = false
      markerHoveringRef.current = false
      onStopHover?.(null)
    }

    const schedulePopupClose = () => {
      clearPopupCloseTimeout()
      popupCloseTimeoutRef.current = window.setTimeout(() => {
        popupCloseTimeoutRef.current = null
        if (markerHoveringRef.current || popupHoveringRef.current) {
          return
        }

        removePopup()
      }, 220)
    }

    if (popupRef.current) {
      removePopup()
    }

    markersRef.current.forEach((marker) => marker.remove())
    markersRef.current = []
    const markerElements = new Map<string, HTMLElement>()
    markerElementsRef.current = markerElements

    routeLabelsRef.current.forEach((label) => label.remove())
    routeLabelsRef.current = []

    routeLayerIdsRef.current.forEach((layerId) => {
      if (map.getLayer(layerId)) {
        map.removeLayer(layerId)
      }
    })
    routeLayerIdsRef.current = []

    routeSourceIdsRef.current.forEach((sourceId) => {
      if (map.getSource(sourceId)) {
        map.removeSource(sourceId)
      }
    })
    routeSourceIdsRef.current = []

    const bounds = new maplibregl.LngLatBounds()

    validStops.forEach((stop, index) => {
      if (!stop.location) {
        return
      }

        const pin = createStopMarkerElement(index, stop.id)
      pin.setAttribute('role', 'button')
      pin.setAttribute('aria-label', `Stop ${index + 1}: ${stop.label}. Open stop details.`)
      pin.tabIndex = 0

      const marker = new maplibregl.Marker({ element: pin, anchor: 'center' })
        .setLngLat([stop.location.lng, stop.location.lat])
        .addTo(map)

      const showPopup = () => {
        clearPopupCloseTimeout()
        const popup =
          popupRef.current ??
          new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12 })

        popupRef.current = popup
        popup.setLngLat([stop.location!.lng, stop.location!.lat])
        popup.setDOMContent(buildStopPopupContent(stop))
        popup.addTo(map)

        const popupElement = popup.getElement()
        const handlePopupMouseEnter = () => {
          popupHoveringRef.current = true
          clearPopupCloseTimeout()
          onStopHover?.(stop.id)
        }
        const handlePopupMouseLeave = () => {
          popupHoveringRef.current = false
          schedulePopupClose()
        }

        popupCleanupRef.current?.()
        popupElement.addEventListener('mouseenter', handlePopupMouseEnter)
        popupElement.addEventListener('mouseleave', handlePopupMouseLeave)
        popupCleanupRef.current = () => {
          popupElement.removeEventListener('mouseenter', handlePopupMouseEnter)
          popupElement.removeEventListener('mouseleave', handlePopupMouseLeave)
        }
      }

      pin.addEventListener('mouseenter', () => {
        markerHoveringRef.current = true
        onStopHover?.(stop.id)
        showPopup()
      })

      pin.addEventListener('focus', () => {
        markerHoveringRef.current = true
        onStopHover?.(stop.id)
        showPopup()
      })

      pin.addEventListener('mouseleave', () => {
        markerHoveringRef.current = false
        schedulePopupClose()
      })

      pin.addEventListener('blur', () => {
        markerHoveringRef.current = false
        schedulePopupClose()
      })

      pin.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        markerHoveringRef.current = true
        onStopHover?.(stop.id)
        showPopup()
      })

      pin.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') {
          return
        }

        event.preventDefault()
        event.stopPropagation()
        markerHoveringRef.current = true
        onStopHover?.(stop.id)
        showPopup()
      })

      pin.addEventListener('dblclick', (event) => {
        event.preventDefault()
        event.stopPropagation()
        onStopDoubleClick?.(stop.id)
      })

      markersRef.current.push(marker)
      markerElements.set(stop.id, pin)
      bounds.extend([stop.location.lng, stop.location.lat])
    })

    const calculateRoutes = async () => {
      if (validStops.length < 2) return
      if (!routesEnabled) return
      if (routeCalculationInFlight.current) {
        return
      }

      routeCalculationInFlight.current = true

      try {
        for (let i = 0; i < validStops.length - 1; i++) {
          const origin = validStops[i].location
          const destination = validStops[i + 1].location

          if (!origin || !destination) {
            continue
          }

          try {
            const routeResponse = await computeRoute({
              origin,
              destination,
              avoidTolls: false,
              avoidHighways: false,
              avoidFerries: false,
            })
            if (cancelled) return

            const polylineData = routeResponse.polyline
            if (!polylineData) {
              console.warn('No polyline data in route', i)
              continue
            }

            const decoded = polyline.decode(polylineData)
            const coordinates = decoded.map(([lat, lng]: [number, number]) => [lng, lat])

            if (coordinates.length === 0) {
              console.warn('Empty polyline for route', i)
              continue
            }

            const sourceId = `route-source-${i}`
            const layerId = `route-line-${i}`
            const casingId = `route-casing-${i}`

            map.addSource(sourceId, {
              type: 'geojson',
              data: {
                type: 'Feature',
                geometry: {
                  type: 'LineString',
                  coordinates,
                },
                properties: {},
              },
            })

            // Route lines stay below campground pins that are already shown.
            const addRouteLayer = (layer: maplibregl.LayerSpecification) => {
              if (map.getLayer(CAMPGROUND_LAYER_ID)) map.addLayer(layer, CAMPGROUND_LAYER_ID)
              else map.addLayer(layer)
            }

            // The casing is added first so the main line draws on top of it.
            const layers = [
              { id: casingId, color: ROUTE_CASING_COLOR, width: ROUTE_WIDTH + 3, opacity: 0.9 },
              { id: layerId, color: ROUTE_COLOR, width: ROUTE_WIDTH, opacity: 1 },
            ]
            routeSourceIdsRef.current.push(sourceId)
            layers.forEach(({ id, color, width, opacity }) => {
              addRouteLayer({
                id,
                type: 'line',
                source: sourceId,
                layout: {
                  'line-join': 'round',
                  'line-cap': 'round',
                },
                paint: {
                  'line-color': color,
                  'line-width': width,
                  'line-opacity': opacity,
                },
              })
              routeLayerIdsRef.current.push(id)
            })

            const distance = formatDistance(routeResponse.distanceMeters)
            const duration = formatDuration(routeResponse.duration)

            const midpoint = coordinates[Math.floor(coordinates.length / 2)]
            const durationText = formatDurationForLabel(duration)

            const labelContent = createRouteLabelElement(durationText)
            labelContent.title = `${validStops[i].label} → ${validStops[i + 1].label}\n${distance} • ${duration}`

            const label = new maplibregl.Marker({ element: labelContent, anchor: 'center' })
              .setLngLat(midpoint as [number, number])
              .addTo(map)
            routeLabelsRef.current.push(label)
          } catch (err) {
            console.error(`Error calculating route ${i + 1}:`, err)
          }
        }
      } finally {
        routeCalculationInFlight.current = false
      }
    }

    const highlightedElement = highlightStopIdRef.current
      ? markerElements.get(highlightStopIdRef.current)
      : undefined
    highlightedElement?.setAttribute('data-stop-highlight', 'true')

    void calculateRoutes()

    if (campgroundsRef.current.length === 0) {
      fitStops(map, validStops, paddingRef.current)
      userMovedRef.current = false
    }

    return () => {
      cancelled = true
      clearPopupCloseTimeout()
      popupCleanupRef.current?.()
      popupCleanupRef.current = null
      routeCalculationInFlight.current = false
    }
  }, [mapReady, stops, onStopHover, onStopDoubleClick, routesEnabled])

  useEffect(() => {
    markerElementsRef.current.forEach((element, id) => {
      if (id === highlightStopId) {
        element.setAttribute('data-stop-highlight', 'true')
      } else {
        element.removeAttribute('data-stop-highlight')
      }
    })
  }, [mapReady, highlightStopId])

  useEffect(() => {
    if (!mapReady || !mapRef.current || !focusRequest) {
      return
    }
    if (lastFocusNonceRef.current === focusRequest.nonce) {
      return
    }
    lastFocusNonceRef.current = focusRequest.nonce

    const location = stopsRef.current.find(
      (stop) => stop.id === focusRequest.stopId
    )?.location
    if (!location) {
      return
    }

    easeIfHidden(mapRef.current, location, paddingRef.current)
  }, [mapReady, focusRequest])

  // Also adds the layers again if a style reload dropped them.
  useEffect(() => {
    if (!mapReady || !mapRef.current) return
    const map = mapRef.current
    if (campgrounds.length === 0) {
      removeCampgrounds(map)
      return
    }
    showCampgrounds(map, campgrounds, selectedCampgroundId)
    const restore = () => {
      if (!map.getSource(CAMPGROUND_SOURCE_ID)) {
        showCampgrounds(map, campgrounds, selectedCampgroundId)
      }
    }
    map.on('styledata', restore)
    return () => {
      map.off('styledata', restore)
    }
  }, [mapReady, campgrounds, selectedCampgroundId])

  useEffect(() => {
    if (!mapReady || !mapRef.current || !hasCampgrounds) return
    const map = mapRef.current
    const handleClick = (event: maplibregl.MapLayerMouseEvent) => {
      const id: unknown = event.features?.[0]?.properties.id
      if (typeof id === 'string') onCampgroundSelectRef.current?.(id)
    }
    const setCursor = (cursor: string) => () => {
      map.getCanvas().style.cursor = cursor
    }
    const showPointer = setCursor('pointer')
    const hidePointer = setCursor('')
    map.on('click', CAMPGROUND_HIT_LAYER_ID, handleClick)
    map.on('mouseenter', CAMPGROUND_HIT_LAYER_ID, showPointer)
    map.on('mouseleave', CAMPGROUND_HIT_LAYER_ID, hidePointer)
    return () => {
      map.off('click', CAMPGROUND_HIT_LAYER_ID, handleClick)
      map.off('mouseenter', CAMPGROUND_HIT_LAYER_ID, showPointer)
      map.off('mouseleave', CAMPGROUND_HIT_LAYER_ID, hidePointer)
      // The map is already removed when the whole component unmounts.
      if (mapRef.current === map) hidePointer()
    }
  }, [mapReady, hasCampgrounds])

  // Fits new results and a changed covered area. Padding is compared by value, so an
  // equal object on a re-render does not move the map.
  const { top, right, bottom, left } = padding ?? {}
  const centerLat = campgroundCenter?.lat
  const centerLng = campgroundCenter?.lng
  useEffect(() => {
    if (!mapReady || !mapRef.current || campgrounds.length === 0) return
    const bounds = new maplibregl.LngLatBounds()
    campgrounds.forEach(({ lat, lng }) => bounds.extend([lng, lat]))
    if (centerLat !== undefined && centerLng !== undefined) {
      bounds.extend([centerLng, centerLat])
    }
    mapRef.current.fitBounds(bounds, {
      padding: paddingRef.current ?? DEFAULT_FIT_PADDING,
      maxZoom: CAMPGROUND_FIT_MAX_ZOOM,
      duration: 0,
    })
  }, [mapReady, campgrounds, centerLat, centerLng, top, right, bottom, left])

  // Runs after the fit, and only when the selection changes.
  useEffect(() => {
    if (!mapReady || !mapRef.current || !selectedCampgroundId) return
    const selected = campgroundsRef.current.find(({ id }) => id === selectedCampgroundId)
    if (selected) easeIfHidden(mapRef.current, selected, paddingRef.current)
  }, [mapReady, selectedCampgroundId])

  useEffect(() => {
    if (!mapReady || !mapRef.current || !onBoundsChange) {
      return
    }

    const map = mapRef.current
    const emitBounds = () => {
      const bounds = map.getBounds()
      const ne = bounds.getNorthEast()
      const sw = bounds.getSouthWest()

      onBoundsChange({
        neLat: ne.lat,
        neLng: ne.lng,
        swLat: sw.lat,
        swLng: sw.lng,
      })
    }

    emitBounds()
    map.on('moveend', emitBounds)

    return () => {
      map.off('moveend', emitBounds)
    }
  }, [mapReady, onBoundsChange])

  useEffect(() => {
    const handleInfoWindowClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null
      const trigger = target?.closest<HTMLElement>('[data-stop-nav-id]')

      if (!trigger) {
        return
      }

      const stopId = trigger.getAttribute('data-stop-nav-id')
      if (stopId) {
        onStopDoubleClick?.(stopId)
      }
    }

    document.addEventListener('click', handleInfoWindowClick)
    return () => {
      document.removeEventListener('click', handleInfoWindowClick)
    }
  }, [onStopDoubleClick])

  const handleEnableRoutes = () => {
    setRoutesEnabled(true)
  }

  return (
    <div
      className="map-wrap"
      role="region"
      aria-label="Trip map"
      aria-describedby={summaryId}
    >
      <p id={summaryId} className="map-summary">
        {mapSummary(stops)}
        {hasCampgrounds &&
          ` ${campgrounds.length} ${campgrounds.length === 1 ? 'campground' : 'campgrounds'} shown.`}
      </p>
      {!routesEnabled && (
        <div className="map-route-banner">
          <p>
            Route calculation is disabled by default to reduce API costs. Click below to enable route visualization.
          </p>
          <button className="map-route-button" onClick={handleEnableRoutes}>
            Calculate Routes
          </button>
        </div>
      )}
      <div className="map-canvas" ref={mapContainerRef}>
        {!mapReady && (
          <div className="map-overlay">
            <p>{mapError ?? 'Loading map...'}</p>
          </div>
        )}
      </div>
    </div>
  )
}
