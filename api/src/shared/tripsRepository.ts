// SQL adapter of the TripsRepository port, over dbo.user_trips and users.current_trip_id.
// No retry/sleep on 40613: query() raises DatabaseUnavailableError.
import { MAX_ID_LENGTH } from '../contract/constants'
import type { StoredTripRow, TripsRepository } from '../core/trips'
import { query, sql } from './db'

const SQL_DUPLICATE_KEY = [2627, 2601]

function isDuplicateKey(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  const e = err as { number?: unknown; originalError?: { number?: unknown } }
  return [e.number, e.originalError?.number].some((n) => typeof n === 'number' && SQL_DUPLICATE_KEY.includes(n))
}

const userParam = (userId: string) => ({ userId: { type: sql.UniqueIdentifier, value: userId } })

const tripParams = (userId: string, tripId: string) => ({
  ...userParam(userId),
  tripId: { type: sql.NVarChar(MAX_ID_LENGTH), value: tripId },
})

const dataParams = (userId: string, tripId: string, data: string) => ({
  ...tripParams(userId, tripId),
  data: { type: sql.NVarChar(sql.MAX), value: data },
})

export const tripsRepository: TripsRepository = {
  async listRows(userId) {
    const rows = await query<{ trip_id: string; data: string; version: number }>(
      'SELECT trip_id, data, version FROM dbo.user_trips WHERE user_id = @userId ORDER BY updated_at DESC',
      userParam(userId),
    )
    return rows.recordset
  },

  async findRow(userId, tripId) {
    const r = await query<StoredTripRow>(
      'SELECT data, version FROM dbo.user_trips WHERE user_id = @userId AND trip_id = @tripId',
      tripParams(userId, tripId),
    )
    return r.recordset[0] ?? null
  },

  async currentTripId(userId) {
    const cur = await query<{ current_trip_id: string | null }>(
      'SELECT current_trip_id FROM dbo.users WHERE id = @userId',
      userParam(userId),
    )
    return cur.recordset[0]?.current_trip_id ?? null
  },

  async create(userId, tripId, data) {
    try {
      await query(
        'INSERT INTO dbo.user_trips (user_id, trip_id, data) VALUES (@userId, @tripId, @data)',
        dataParams(userId, tripId, data),
      )
    } catch (err) {
      if (isDuplicateKey(err)) return false
      throw err
    }
    return true
  },

  async replace(userId, tripId, data, baseVersion) {
    // Single atomic conditional UPDATE: no read-then-write race.
    const res = await query<{ version: number }>(
      `UPDATE dbo.user_trips
         SET data = @data, version = version + 1, updated_at = SYSUTCDATETIME()
         OUTPUT inserted.version
         WHERE user_id = @userId AND trip_id = @tripId AND version = @baseVersion`,
      { ...dataParams(userId, tripId, data), baseVersion: { type: sql.Int, value: baseVersion } },
    )
    return res.recordset[0]?.version ?? null
  },

  async remove(userId, tripId) {
    await query(
      `DELETE FROM dbo.user_trips WHERE user_id = @userId AND trip_id = @tripId;
       UPDATE dbo.users SET current_trip_id = NULL WHERE id = @userId AND current_trip_id = @tripId;`,
      tripParams(userId, tripId),
    )
  },

  async createIfAbsent(userId, tripId, data) {
    try {
      const res = await query(
        `INSERT INTO dbo.user_trips (user_id, trip_id, data)
           SELECT @userId, @tripId, @data
           WHERE NOT EXISTS (SELECT 1 FROM dbo.user_trips WHERE user_id = @userId AND trip_id = @tripId)`,
        dataParams(userId, tripId, data),
      )
      return (res.rowsAffected?.[0] ?? 0) > 0
    } catch (err) {
      if (!isDuplicateKey(err)) throw err
      return false // lost a race with a concurrent insert
    }
  },

  async setCurrentTripId(userId, tripId) {
    await query('UPDATE dbo.users SET current_trip_id = @currentTripId WHERE id = @userId', {
      ...userParam(userId),
      currentTripId: { type: sql.NVarChar(MAX_ID_LENGTH), value: tripId },
    })
  },
}
