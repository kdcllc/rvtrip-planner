import { createContext } from 'react';

import type { Campground } from '@contract/campground';

type CampgroundSearchStatus = 'idle' | 'loading' | 'done';

export type CampgroundSearchNotice =
  | 'osm-unavailable'
  | 'federal-unavailable'
  | 'federal-rate-limited';

export interface CampgroundSearchState {
  status: CampgroundSearchStatus;
  stopId: string | null;
  center: { lat: number; lng: number } | null;
  radiusMi: number | null;
  campgrounds: Campground[];
  notices: CampgroundSearchNotice[];
  selectedId: string | null;
}

export interface CampgroundSearchContextType extends CampgroundSearchState {
  /** Runs an on-demand search; supersedes any earlier one and never rejects. */
  search: (stopId: string, center: { lat: number; lng: number }, radiusMi: number) => Promise<void>;
  select: (id: string | null) => void;
  clear: () => void;
}

export const IDLE_CAMPGROUND_SEARCH: CampgroundSearchState = {
  status: 'idle',
  stopId: null,
  center: null,
  radiusMi: null,
  campgrounds: [],
  notices: [],
  selectedId: null,
};

/** The default value is inert, so consumers render without a provider. */
export const CampgroundSearchContext = createContext<CampgroundSearchContextType>({
  ...IDLE_CAMPGROUND_SEARCH,
  search: () => Promise.resolve(),
  select: () => {},
  clear: () => {},
});
