import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import type { Campground } from '@contract/campground'

export const CAMPGROUND_SOURCE_ID = 'campgrounds'
/** Invisible, 44px wide: the layer that takes clicks and hover. */
export const CAMPGROUND_HIT_LAYER_ID = 'campgrounds-hit'
export const CAMPGROUND_LAYER_ID = 'campgrounds'
const RING_LAYER_ID = 'campgrounds-selected'
const LABEL_LAYER_ID = 'campgrounds-label'
const LAYER_IDS = [CAMPGROUND_LAYER_ID, RING_LAYER_ID, LABEL_LAYER_ID, CAMPGROUND_HIT_LAYER_ID]

// Violet, apart from the orange stops and the teal route. The basemap is light in both app
// themes. WCAG contrast: land #f2efe9 6.2:1, water #aad3df 4.5:1, white outline 7.1:1.
const PIN_COLOR = '#6d28d9'
const LABEL_COLOR = '#4c1d95'
const HALO_COLOR = '#ffffff'

const toFeatures = (campgrounds: Campground[], selectedId: string | null) => ({
  type: 'FeatureCollection' as const,
  features: campgrounds.map((campground) => ({
    type: 'Feature' as const,
    geometry: { type: 'Point' as const, coordinates: [campground.lng, campground.lat] },
    properties: {
      id: campground.id,
      name: campground.name,
      selected: campground.id === selectedId,
    },
  })),
})

/** Adds the campground source and layers, or updates the data if they are there. */
export const showCampgrounds = (
  map: MapLibreMap,
  campgrounds: Campground[],
  selectedId: string | null
): void => {
  const data = toFeatures(campgrounds, selectedId)
  if (map.getSource(CAMPGROUND_SOURCE_ID)) {
    ;(map.getSource(CAMPGROUND_SOURCE_ID) as GeoJSONSource).setData(data)
    return
  }

  const source = CAMPGROUND_SOURCE_ID
  map.addSource(source, { type: 'geojson', data })
  map.addLayer({
    id: CAMPGROUND_LAYER_ID,
    type: 'circle',
    source,
    paint: {
      'circle-color': PIN_COLOR,
      'circle-radius': ['case', ['get', 'selected'], 10, 7],
      'circle-stroke-color': HALO_COLOR,
      'circle-stroke-width': 2,
    },
  })
  map.addLayer({
    id: RING_LAYER_ID,
    type: 'circle',
    source,
    filter: ['==', ['get', 'selected'], true],
    paint: {
      'circle-opacity': 0,
      'circle-radius': 14,
      'circle-stroke-color': PIN_COLOR,
      'circle-stroke-width': 3,
    },
  })
  // The style has no glyphs URL, so MapLibre draws the text with local fonts.
  map.addLayer({
    id: LABEL_LAYER_ID,
    type: 'symbol',
    source,
    minzoom: 11,
    layout: {
      'text-field': ['get', 'name'],
      'text-size': 12,
      'text-anchor': 'top',
      'text-offset': [0, 1.4],
    },
    paint: {
      'text-color': LABEL_COLOR,
      'text-halo-color': HALO_COLOR,
      'text-halo-width': 1.5,
    },
  })
  map.addLayer({
    id: CAMPGROUND_HIT_LAYER_ID,
    type: 'circle',
    source,
    paint: { 'circle-radius': 22, 'circle-opacity': 0 },
  })
}

export const removeCampgrounds = (map: MapLibreMap): void => {
  LAYER_IDS.forEach((id) => {
    if (map.getLayer(id)) map.removeLayer(id)
  })
  if (map.getSource(CAMPGROUND_SOURCE_ID)) map.removeSource(CAMPGROUND_SOURCE_ID)
}
