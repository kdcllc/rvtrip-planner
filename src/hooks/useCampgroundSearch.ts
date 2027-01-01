import { useContext } from 'react';

import { CampgroundSearchContext, type CampgroundSearchContextType } from './campgroundSearchContext';

/** Outside a provider this returns an inert idle value. */
export function useCampgroundSearch(): CampgroundSearchContextType {
  return useContext(CampgroundSearchContext);
}
