// SQL cache of campground search results (dbo.campground_cache): public campground data only.
// Freshness is the caller's decision, based on `fetchedAt` and `complete`.
import { CampgroundSchema, type Campground } from '../contract/campground'
import { query, sql } from './db'

export interface CachedCampgrounds {
  campgrounds: Campground[]
  fetchedAt: Date
  complete: boolean
}

interface CacheRow {
  payload: string
  is_complete: boolean
  fetched_at: Date
}

/** Searches within the same 0.1 degree cell and radius share one entry. */
export function cacheKey(lat: number, lng: number, radiusMi: number): string {
  // `+ 0` turns -0 into 0, so both sides of the equator / meridian give one key.
  const round = (value: number) => (Math.round(value * 10) / 10 + 0).toFixed(1)
  return `${round(lat)},${round(lng)},${radiusMi}`
}

function parsePayload(payload: string): Campground[] | null {
  let json: unknown
  try {
    json = JSON.parse(payload)
  } catch {
    return null
  }
  const parsed = CampgroundSchema.array().safeParse(json)
  return parsed.success ? parsed.data : null
}

/** The cached entry, or null when absent or no longer matching the contract. */
export async function readCache(key: string): Promise<CachedCampgrounds | null> {
  const result = await query<CacheRow>(
    'SELECT payload, is_complete, fetched_at FROM dbo.campground_cache WHERE cache_key = @key',
    { key: { type: sql.NVarChar(64), value: key } },
  )
  const row = result.recordset[0]
  if (!row) return null
  const campgrounds = parsePayload(row.payload)
  if (!campgrounds) return null
  return { campgrounds, fetchedAt: row.fetched_at, complete: row.is_complete }
}

/** Inserts or replaces the entry and stamps it with the current time. */
export async function writeCache(
  key: string,
  campgrounds: Campground[],
  complete: boolean,
): Promise<void> {
  await query(
    `MERGE dbo.campground_cache WITH (HOLDLOCK) AS t
     USING (SELECT @key AS cache_key) AS s ON t.cache_key = s.cache_key
     WHEN MATCHED THEN
       UPDATE SET payload = @payload, is_complete = @complete, fetched_at = SYSUTCDATETIME()
     WHEN NOT MATCHED THEN
       INSERT (cache_key, payload, is_complete, fetched_at)
       VALUES (@key, @payload, @complete, SYSUTCDATETIME());`,
    {
      key: { type: sql.NVarChar(64), value: key },
      payload: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(campgrounds) },
      complete: { type: sql.Bit, value: complete },
    },
  )
}
