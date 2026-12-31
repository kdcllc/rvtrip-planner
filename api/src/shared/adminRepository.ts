// SQL behind the admin console (the AdminRepository port). Every statement is a constant string;
// values travel only as parameters.
import type { AdminUserRecord, NewAdminAuditEntry } from '../core/admin'
import type { AuditedAdminRepository } from '../core/adminUsers'
import type { AdminAuditEntry, AdminInviteCodeSummary } from '../contract/admin'
import { query, sql } from './db'
import { INVITE_CODE_TTL_DAYS } from './inviteCodes'
import type { ApiUser } from './types'

// One batch, one transaction. The purge audit row is written inside it when an admin is given.
const PURGE_SQL = `SET XACT_ABORT ON;
BEGIN TRAN;
DECLARE @gone TABLE (id uniqueidentifier PRIMARY KEY);
INSERT INTO @gone SELECT id FROM dbo.users WHERE deleted_at < @cutoff;
DELETE FROM dbo.sessions WHERE user_id IN (SELECT id FROM @gone);
DELETE FROM dbo.password_reset_tokens WHERE user_id IN (SELECT id FROM @gone);
DELETE FROM dbo.trips WHERE user_id IN (SELECT id FROM @gone);
DELETE FROM dbo.user_trips WHERE user_id IN (SELECT id FROM @gone) OR deleted_at < @cutoff;
DECLARE @trips int = @@ROWCOUNT;
DELETE FROM dbo.vehicle_profiles WHERE user_id IN (SELECT id FROM @gone);
UPDATE dbo.invite_codes SET used_by_user_id = NULL WHERE used_by_user_id IN (SELECT id FROM @gone);
DELETE FROM dbo.users WHERE id IN (SELECT id FROM @gone);
DECLARE @users int = @@ROWCOUNT;
IF @adminUserId IS NOT NULL AND (@users > 0 OR @trips > 0)
  INSERT INTO dbo.admin_audit (admin_user_id, admin_email, action, detail)
  VALUES (@adminUserId, @adminEmail, N'purge', CONCAT(N'users=', @users, N' trips=', @trips));
COMMIT;
SELECT @users AS users, @trips AS trips;`

const USERS_SQL = `SELECT u.id, u.email, u.created_at, u.last_login_at, u.disabled_at, u.deleted_at,
  (SELECT COUNT(*) FROM dbo.user_trips t WHERE t.user_id = u.id AND t.deleted_at IS NULL) AS trip_count
  FROM dbo.users u WHERE @id IS NULL OR u.id = @id ORDER BY u.created_at DESC`

const INVITES_SQL = `SELECT LEFT(c.code_hash, 16) AS id, r.email AS email,
  DATEADD(day, -@ttlDays, c.expires_at) AS created_at, c.expires_at, c.used_at, c.revoked, u.email AS used_by_email
  FROM dbo.invite_codes c
  LEFT JOIN dbo.invite_requests r ON r.id = c.request_id
  LEFT JOIN dbo.users u ON u.id = c.used_by_user_id
  ORDER BY c.expires_at DESC`

const INSERT_AUDIT_SQL = `INSERT INTO dbo.admin_audit (admin_user_id, admin_email, target_user_id, trip_id, action, detail)
  VALUES (@adminUserId, @adminEmail, @targetUserId, @tripId, @action, @detail)`

// One transaction: the audit row (and any follow-up) happens only when the update changed a row,
// and a failed insert rolls the update back. @action is NULL when no audit row is wanted.
const audited = (update: string, onChange = '') => `SET XACT_ABORT ON;
BEGIN TRAN;
${update};
DECLARE @changed int = @@ROWCOUNT;
IF @changed > 0
BEGIN
${onChange}
IF @action IS NOT NULL ${INSERT_AUDIT_SQL};
END
COMMIT;`

// A user already in the requested state is found (1) but not changed, so writes no audit row.
const DISABLE_SQL = `${audited(`UPDATE dbo.users SET disabled_at = CASE WHEN @disabled = 1 THEN SYSUTCDATETIME() END
  WHERE id = @id AND ((@disabled = 1 AND disabled_at IS NULL) OR (@disabled = 0 AND disabled_at IS NOT NULL))`)}
SELECT COUNT(*) AS changed FROM dbo.users WHERE id = @id;`

const DELETE_SQL = `${audited('UPDATE dbo.users SET deleted_at = SYSUTCDATETIME() WHERE id = @id AND deleted_at IS NULL')}
SELECT @changed AS changed;`

// Sessions from before the delete must not come back to life with the account.
const RESTORE_SQL = `${audited(
  'UPDATE dbo.users SET deleted_at = NULL WHERE id = @id AND deleted_at IS NOT NULL',
  'DELETE FROM dbo.sessions WHERE user_id = @id;',
)}
SELECT @changed AS changed;`

const REVOKE_SQL = `${audited(`UPDATE dbo.invite_codes SET revoked = 1
  WHERE LEFT(code_hash, 16) = @handle AND used_at IS NULL AND revoked = 0 AND expires_at > SYSUTCDATETIME()`)}
IF @changed > 0 SELECT 'revoked' AS outcome;
ELSE IF EXISTS (SELECT 1 FROM dbo.invite_codes WHERE LEFT(code_hash, 16) = @handle) SELECT 'already_used' AS outcome;
ELSE SELECT 'not_found' AS outcome;`

// created_at is returned at full precision so the paging cursor neither skips nor repeats rows.
const AUDIT_SQL = `SELECT TOP (@take) a.id, a.admin_email, a.target_user_id, u.email AS target_email, a.trip_id,
  a.action, a.detail, CONVERT(varchar(33), SWITCHOFFSET(a.created_at, '+00:00'), 127) AS created_at
  FROM dbo.admin_audit a LEFT JOIN dbo.users u ON u.id = a.target_user_id
  WHERE (@userId IS NULL OR a.target_user_id = @userId)
    AND (@before IS NULL OR a.created_at < CAST(@before AS datetimeoffset)
      OR (a.created_at = CAST(@before AS datetimeoffset) AND a.id < @beforeId))
  ORDER BY a.created_at DESC, a.id DESC`

const FUEL_SQL = `SELECT area, product, CONVERT(varchar(10), week, 23) AS latest_week, fetched_at
  FROM (SELECT area, product, week, fetched_at,
          ROW_NUMBER() OVER (PARTITION BY area, product ORDER BY week DESC) AS rn
        FROM dbo.fuel_price_weekly) AS f
  WHERE rn = 1 ORDER BY area, product`

type UserRow = {
  id: string
  email: string
  created_at: Date | string
  last_login_at: Date | string | null
  disabled_at: Date | string | null
  deleted_at: Date | string | null
  trip_count: number
}

type InviteRow = {
  id: string
  email: string | null
  created_at: Date | string
  expires_at: Date | string
  used_at: Date | string | null
  revoked: boolean
  used_by_email: string | null
}

type AuditRow = {
  id: number | string
  admin_email: string
  target_user_id: string | null
  target_email: string | null
  trip_id: string | null
  action: AdminAuditEntry['action']
  detail: string | null
  created_at: string
}

type FuelRow = { area: string; product: string; latest_week: string | null; fetched_at: Date | string | null }

const iso = (v: Date | string) => new Date(v).toISOString()
const isoOrNull = (v: Date | string | null) => (v ? iso(v) : null)

function toUser(r: UserRow): AdminUserRecord {
  return {
    id: r.id,
    email: r.email,
    createdAt: iso(r.created_at),
    lastLoginAt: isoOrNull(r.last_login_at),
    tripCount: Number(r.trip_count),
    status: r.deleted_at ? 'deleted' : r.disabled_at ? 'disabled' : 'active',
    deletedAt: isoOrNull(r.deleted_at),
  }
}

function inviteStatus(r: InviteRow): AdminInviteCodeSummary['status'] {
  if (r.used_at) return 'used'
  if (r.revoked) return 'revoked'
  return new Date(r.expires_at).getTime() <= Date.now() ? 'expired' : 'pending'
}

const toInvite = (r: InviteRow): AdminInviteCodeSummary => ({
  id: r.id,
  email: r.email,
  createdAt: iso(r.created_at),
  expiresAt: iso(r.expires_at),
  usedAt: isoOrNull(r.used_at),
  usedByEmail: r.used_by_email,
  revoked: Boolean(r.revoked),
  status: inviteStatus(r),
})

const idParam = (id: string | null) => ({ type: sql.UniqueIdentifier, value: id })

const auditParams = (entry: NewAdminAuditEntry | undefined) => ({
  adminUserId: idParam(entry?.adminUserId ?? null),
  adminEmail: { type: sql.NVarChar(320), value: entry?.adminEmail ?? null },
  targetUserId: idParam(entry?.targetUserId ?? null),
  tripId: { type: sql.NVarChar(128), value: entry?.tripId ?? null },
  action: { type: sql.NVarChar(40), value: entry?.action ?? null },
  detail: { type: sql.NVarChar(400), value: entry?.detail ?? null },
})

async function changed(text: string, params: Parameters<typeof query>[1]): Promise<boolean> {
  const result = await query<{ changed: number }>(text, params)
  return (result.recordset[0]?.changed ?? 0) > 0
}

/** Rejects when the database cannot answer. */
export async function pingDatabase(): Promise<void> {
  await query('SELECT 1 AS ok')
}

/** `purgeActor` is the admin recorded for a purge. */
export function createAdminRepository(purgeActor?: ApiUser): AuditedAdminRepository {
  return {
    async listUsers() {
      const result = await query<UserRow>(USERS_SQL, { id: idParam(null) })
      return result.recordset.map(toUser)
    },
    async getUser(id) {
      const result = await query<UserRow>(USERS_SQL, { id: idParam(id) })
      return result.recordset[0] ? toUser(result.recordset[0]) : null
    },
    setDisabled: (id, disabled, audit) =>
      changed(DISABLE_SQL, { id: idParam(id), disabled: { type: sql.Bit, value: disabled }, ...auditParams(audit) }),
    softDeleteUser: (id, audit) => changed(DELETE_SQL, { id: idParam(id), ...auditParams(audit) }),
    restoreUser: (id, audit) => changed(RESTORE_SQL, { id: idParam(id), ...auditParams(audit) }),
    async purgeDeletedBefore(cutoff) {
      const result = await query<{ users: number; trips: number }>(PURGE_SQL, {
        cutoff: { type: sql.DateTimeOffset, value: cutoff },
        adminUserId: idParam(purgeActor?.id ?? null),
        adminEmail: { type: sql.NVarChar(320), value: purgeActor?.email ?? null },
      })
      return result.recordset[0] ?? { users: 0, trips: 0 }
    },
    async listInviteCodes() {
      const result = await query<InviteRow>(INVITES_SQL, { ttlDays: { type: sql.Int, value: INVITE_CODE_TTL_DAYS } })
      return result.recordset.map(toInvite)
    },
    async revokeInviteCode(handle, audit) {
      const result = await query<{ outcome: 'revoked' | 'not_found' | 'already_used' }>(REVOKE_SQL, {
        handle: { type: sql.NVarChar(16), value: handle },
        ...auditParams(audit),
      })
      return result.recordset[0]?.outcome ?? 'not_found'
    },
    async insertAudit(entry) {
      await query(INSERT_AUDIT_SQL, auditParams(entry))
    },
    async listAudit({ userId, before, limit }) {
      // The cursor is `createdAt|id`; a bare datetime (no id) is still accepted.
      const [beforeAt, beforeId] = before?.split('|') ?? []
      const result = await query<AuditRow>(AUDIT_SQL, {
        take: { type: sql.Int, value: limit + 1 },
        userId: idParam(userId ?? null),
        before: { type: sql.NVarChar(40), value: beforeAt ?? null },
        beforeId: { type: sql.BigInt, value: beforeId ?? null },
      })
      const entries = result.recordset.slice(0, limit).map((r) => ({
        id: String(r.id),
        adminEmail: r.admin_email,
        targetUserId: r.target_user_id,
        targetEmail: r.target_email,
        tripId: r.trip_id,
        action: r.action,
        detail: r.detail,
        createdAt: r.created_at,
      }))
      const more = result.recordset.length > limit
      const last = entries[entries.length - 1]
      return { entries, nextBefore: more ? `${last.createdAt}|${last.id}` : null }
    },
    async fuelSeriesFreshness() {
      const result = await query<FuelRow>(FUEL_SQL)
      return result.recordset.map((r) => ({
        area: r.area,
        product: r.product,
        latestWeek: r.latest_week,
        fetchedAt: isoOrNull(r.fetched_at),
      }))
    },
  }
}
