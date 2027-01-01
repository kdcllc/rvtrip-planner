// Federal campgrounds from GET /api/campgrounds.
import { CampgroundSearchResponseSchema } from '@contract/campground'
import { apiGet } from '../auth/apiClient'
import type { CampgroundSearchQuery, CampgroundSearchResponse } from '../../types/api'

class FederalCampgroundsError extends Error {
  /** HTTP status; 0 for a network failure. 401 means the session has expired. */
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'FederalCampgroundsError'
    this.status = status
  }
}

/** A 503 resolves as `federal: 'unavailable'`; every other failure throws. */
export const fetchFederalCampgrounds = async ({
  lat,
  lng,
  radiusMi,
}: CampgroundSearchQuery): Promise<CampgroundSearchResponse> => {
  const query = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
    radiusMi: String(radiusMi),
  })
  const result = await apiGet<unknown>(`/api/campgrounds?${query.toString()}`)

  if (result.kind === 'database-waking') return { campgrounds: [], federal: 'unavailable' }
  if (result.kind !== 'success') throw new FederalCampgroundsError(result.error, result.status)

  const parsed = CampgroundSearchResponseSchema.safeParse(result.data)
  if (!parsed.success) throw new FederalCampgroundsError('Invalid response', result.status)
  return parsed.data
}
