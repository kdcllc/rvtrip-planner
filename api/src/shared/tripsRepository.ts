// SQL adapter of the TripsRepository port, over dbo.user_trips and users.current_trip_id.
// No retry/sleep on 40613: query() raises DatabaseUnavailableError.
import { MAX_ID_LENGTH } from '../contract/constants'
import type { StoredTripRow, TripAudit, TripsRepository } from '../core/trips'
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

// One transaction, as for account changes: the audit row is written only when the update changed a
// row, and a failed insert rolls the update back.
const auditedTripChange = (update: string, after = '') => `SET XACT_ABORT ON;
BEGIN TRAN;
${update};
DECLARE @changed int = @@ROWCOUNT;
IF @changed > 0
  INSERT INTO dbo.admin_audit (admin_user_id, admin_email, target_user_id, trip_id, action)
  VALUES (@adminUserId, @adminEmail, @userId, @tripId, @action);
${after}
COMMIT;
SELECT @changed AS changed;`

/** Runs the update (and `after`), audited when asked; true when the update changed a row. */
async function changeTrip(userId: string, tripId: string, audit: TripAudit | undefined, update: string, after = '') {
  if (!audit) {
    const res = await query(`${update};\n${after}`, tripParams(userId, tripId))
    return (res.rowsAffected?.[0] ?? 0) > 0
  }
  const res = await query<{ changed: number }>(auditedTripChange(update, after), {
    ...tripParams(userId, tripId),
    adminUserId: { type: sql.UniqueIdentifier, value: audit.adminUserId },
    adminEmail: { type: sql.NVarChar(sql.MAX), value: audit.adminEmail },
    action: { type: sql.NVarChar(sql.MAX), value: audit.action },
  })
  return (res.recordset[0]?.changed ?? 0) > 0
}

/**
 * Inserts the trip, or writes it afresh over a soft-deleted row of the same id. A live row is left
 * alone (false). One batch: the insert skips any existing row, the update touches only a deleted one.
 */
async function insertOrReplaceDeleted(userId: string, tripId: string, data: string): Promise<boolean> {
  try {
    const res = await query(
      `INSERT INTO dbo.user_trips (user_id, trip_id, data)
         SELECT @userId, @tripId, @data
         WHERE NOT EXISTS (SELECT 1 FROM dbo.user_trips WHERE user_id = @userId AND trip_id = @tripId);
       UPDATE dbo.user_trips
         SET data = @data, version = 1, created_at = SYSUTCDATETIME(), updated_at = SYSUTCDATETIME(), deleted_at = NULL
         WHERE user_id = @userId AND trip_id = @tripId AND deleted_at IS NOT NULL;`,
      dataParams(userId, tripId, data),
    )
    return !res.rowsAffected?.every((n) => n === 0)
  } catch (err) {
    if (!isDuplicateKey(err)) throw err
    return false // lost a race with a concurrent insert
  }
}

export const tripsRepository: TripsRepository = {
  async listRows(userId) {
    const rows = await query<{ trip_id: string; data: string; version: number }>(
      'SELECT trip_id, data, version FROM dbo.user_trips WHERE user_id = @userId AND deleted_at IS NULL ORDER BY updated_at DESC',
      userParam(userId),
    )
    return rows.recordset.map(({ trip_id, data, version }) => ({ tripId: trip_id, data, version }))
  },

  async findRow(userId, tripId) {
    const r = await query<StoredTripRow>(
      'SELECT data, version FROM dbo.user_trips WHERE user_id = @userId AND trip_id = @tripId AND deleted_at IS NULL',
      tripParams(userId, tripId),
    )
    return r.recordset[0] ?? null
  },

  async currentTripId(userId) {
    const cur = await query<{ current_trip_id: string | null }>(
      `SELECT current_trip_id FROM dbo.users AS u
         WHERE u.id = @userId AND NOT EXISTS (SELECT 1 FROM dbo.user_trips t
           WHERE t.user_id = u.id AND t.trip_id = u.current_trip_id AND t.deleted_at IS NOT NULL)`,
      userParam(userId),
    )
    return cur.recordset[0]?.current_trip_id ?? null
  },

  create: insertOrReplaceDeleted,

  async replace(userId, tripId, data, baseVersion) {
    // Single atomic conditional UPDATE: no read-then-write race.
    const res = await query<{ version: number }>(
      `UPDATE dbo.user_trips
         SET data = @data, version = version + 1, updated_at = SYSUTCDATETIME()
         OUTPUT inserted.version
         WHERE user_id = @userId AND trip_id = @tripId AND version = @baseVersion AND deleted_at IS NULL`,
      { ...dataParams(userId, tripId, data), baseVersion: { type: sql.Int, value: baseVersion } },
    )
    return res.recordset[0]?.version ?? null
  },

  createIfAbsent: insertOrReplaceDeleted,

  async setCurrentTripId(userId, tripId) {
    await query('UPDATE dbo.users SET current_trip_id = @currentTripId WHERE id = @userId', {
      ...userParam(userId),
      currentTripId: { type: sql.NVarChar(MAX_ID_LENGTH), value: tripId },
    })
  },

  softRemove: (userId, tripId, audit) =>
    changeTrip(
      userId,
      tripId,
      audit,
      `UPDATE dbo.user_trips SET deleted_at = SYSUTCDATETIME()
         WHERE user_id = @userId AND trip_id = @tripId AND deleted_at IS NULL`,
      'UPDATE dbo.users SET current_trip_id = NULL WHERE id = @userId AND current_trip_id = @tripId;',
    ),

  restore: (userId, tripId, audit) =>
    changeTrip(
      userId,
      tripId,
      audit,
      `UPDATE dbo.user_trips SET deleted_at = NULL
         WHERE user_id = @userId AND trip_id = @tripId AND deleted_at IS NOT NULL`,
    ),

  async listDeleted(userId) {
    const res = await query<{ trip_id: string; name: string | null; deleted_at: Date }>(
      // JSON_VALUE raises on invalid JSON, which would fail the whole list.
      `SELECT trip_id, CASE WHEN ISJSON(data) = 1 THEN JSON_VALUE(data, '$.name') END AS name, deleted_at
         FROM dbo.user_trips
         WHERE user_id = @userId AND deleted_at IS NOT NULL ORDER BY deleted_at DESC`,
      userParam(userId),
    )
    return res.recordset.map((r) => ({ tripId: r.trip_id, name: r.name ?? '', deletedAt: r.deleted_at.toISOString() }))
  },
}
