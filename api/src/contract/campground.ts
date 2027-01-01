// Campground search results and the query/response of GET /api/campgrounds.
import { z } from 'zod'

export const CampgroundSourceSchema = z.enum(['ridb', 'osm', 'state-park'])
export const HookupSchema = z.enum(['none', 'electric', 'water-electric', 'full'])

const LatitudeSchema = z.number().min(-90).max(90)
const LongitudeSchema = z.number().min(-180).max(180)
const HttpsUrlSchema = z.url({ protocol: /^https$/ })

export const CampgroundSchema = z.object({
  // Source-prefixed, e.g. ridb:123, osm:node/5, sc:edisto-beach.
  id: z.string().regex(/^[a-z]+:\S+$/),
  name: z.string(),
  lat: LatitudeSchema,
  lng: LongitudeSchema,
  source: CampgroundSourceSchema,
  // Every source that reported this place, for merged results.
  sources: z.array(CampgroundSourceSchema).nonempty(),
  operator: z.string().optional(),
  state: z.string().length(2).optional(),
  rvMaxLengthFt: z.number().positive().optional(),
  hookups: HookupSchema.optional(),
  reservable: z.boolean().optional(),
  bookingUrl: HttpsUrlSchema.optional(),
  websiteUrl: HttpsUrlSchema.optional(),
  phone: z.string().optional(),
  bookingWindow: z
    .object({
      monthsAhead: z.number(),
      maxNights: z.number().optional(),
    })
    .optional(),
  distanceMi: z.number().optional(),
})

/** Query string of the campground search; values arrive as text. */
export const CampgroundSearchQuerySchema = z.object({
  lat: z.coerce.number().pipe(LatitudeSchema),
  lng: z.coerce.number().pipe(LongitudeSchema),
  radiusMi: z.coerce.number().int().min(5).max(100).default(25),
})

export const CampgroundSearchResponseSchema = z.object({
  campgrounds: z.array(CampgroundSchema),
  federal: z.enum(['ok', 'unavailable', 'rate-limited']),
})

export type CampgroundSource = z.infer<typeof CampgroundSourceSchema>
export type Hookup = z.infer<typeof HookupSchema>
export type Campground = z.infer<typeof CampgroundSchema>
export type CampgroundSearchQuery = z.infer<typeof CampgroundSearchQuerySchema>
export type CampgroundSearchResponse = z.infer<typeof CampgroundSearchResponseSchema>
