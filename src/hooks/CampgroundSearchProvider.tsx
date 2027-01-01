import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { CampgroundSearchContext, IDLE_CAMPGROUND_SEARCH } from './campgroundSearchContext';
import type {
  CampgroundSearchContextType,
  CampgroundSearchNotice,
  CampgroundSearchState,
} from './campgroundSearchContext';
import { mergeCampgrounds, nearbyStateParks } from '../domain/campsite/campgrounds';
import { fetchFederalCampgrounds } from '../services/campsites/campgroundsApiClient';
import { fetchOsmCampgrounds } from '../services/campsites/overpassClient';

interface CampgroundSearchProviderProps {
  /** Results belong to one trip: a different id clears them. */
  tripId: string | null;
  children: React.ReactNode;
}

export function CampgroundSearchProvider({ tripId, children }: CampgroundSearchProviderProps) {
  const [state, setState] = useState<CampgroundSearchState>(IDLE_CAMPGROUND_SEARCH);
  const [stateTripId, setStateTripId] = useState(tripId);
  const activeSearch = useRef<AbortController | null>(null);

  // Reset during render so no consumer sees the previous trip's results.
  if (stateTripId !== tripId) {
    setStateTripId(tripId);
    setState(IDLE_CAMPGROUND_SEARCH);
  }

  // Cancels the in-flight search when the trip changes or the provider unmounts.
  useLayoutEffect(() => () => activeSearch.current?.abort(), [tripId]);

  const search = useCallback<CampgroundSearchContextType['search']>(
    async (stopId, center, radiusMi) => {
      activeSearch.current?.abort();
      const controller = new AbortController();
      activeSearch.current = controller;
      setState({ ...IDLE_CAMPGROUND_SEARCH, status: 'loading', stopId, center, radiusMi });

      const query = { lat: center.lat, lng: center.lng, radiusMi };
      const [osm, federal] = await Promise.allSettled([
        fetchOsmCampgrounds(query, { signal: controller.signal }),
        fetchFederalCampgrounds(query),
      ]);
      if (controller.signal.aborted) return;

      const notices: CampgroundSearchNotice[] = [];
      if (osm.status === 'rejected') notices.push('osm-unavailable');
      if (federal.status === 'rejected' || federal.value.federal === 'unavailable') {
        notices.push('federal-unavailable');
      } else if (federal.value.federal === 'rate-limited') {
        notices.push('federal-rate-limited');
      }

      const campgrounds = mergeCampgrounds(
        [
          nearbyStateParks(center, radiusMi),
          osm.status === 'fulfilled' ? osm.value : [],
          federal.status === 'fulfilled' ? federal.value.campgrounds : [],
        ],
        center,
      ).filter((campground) => campground.distanceMi <= radiusMi);

      setState((current) => ({ ...current, status: 'done', campgrounds, notices }));
    },
    [],
  );

  const select = useCallback((selectedId: string | null) => {
    setState((current) => ({ ...current, selectedId }));
  }, []);

  const clear = useCallback(() => {
    activeSearch.current?.abort();
    setState(IDLE_CAMPGROUND_SEARCH);
  }, []);

  const value = useMemo(
    () => ({ ...state, search, select, clear }),
    [state, search, select, clear],
  );

  return (
    <CampgroundSearchContext.Provider value={value}>
      {children}
    </CampgroundSearchContext.Provider>
  );
}
