// Backlog-sweep-2 API regressions (B16, B22, B23, admin trip audit params) through the real
// handlers, core and repositories. The database is a small in-memory stand-in behind the mssql
// driver; it applies only the clauses each statement actually contains.
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Params = Record<string, unknown>
type TripRow = { userId: string; tripId: string; data: string; version: number; deletedAt: Date | null }

const h = vi.hoisted(() => ({
  run: vi.fn(),
  requireAdmin: vi.fn(),
  validateSession: vi.fn(),
}))

vi.mock('mssql', () => {
  class ConnectionPool {
    static parseConnectionString = () => ({})
    connect = async () => this
    request = () => {
      const params: Record<string, unknown> = {}
      return {
        input: (name: string, _type: unknown, value: unknown) => {
          params[name] = value
        },
        query: async (text: string) => h.run(text.replace(/\s+/g, ' '), params),
      }
    }
  }
  const types = { UniqueIdentifier: 'uid', Int: 'int', BigInt: 'bigint', MAX: 'max', NVarChar: () => 'nvarchar' }
  return { default: { ConnectionPool, ...types } }
})
vi.mock('@azure/functions', () => ({ app: { http: vi.fn() } }))
vi.mock('../shared/admin', () => ({ requireAdmin: h.requireAdmin }))
vi.mock('../shared/session', () => ({
  validateSession: h.validateSession,
  revokeAllSessionsForUser: vi.fn(),
}))

import { adminDeleteUserTrip, adminRestoreUserTrip } from '../functions/adminUserTrips'
import { adminRestoreUser } from '../functions/adminUsers'
import { deleteTrip, getTrips } from '../functions/trips'
import { createAdminRepository } from '../shared/adminRepository'

process.env.SQL_CONNECTION_STRING = 'test'
process.env.APP_BASE_URL = 'https://app.example.com'

const ADMIN = { id: '00000000-0000-0000-0000-00000000000a', email: 'a@x.y', isAdmin: true }
const PAT = '00000000-0000-0000-0000-00000000000c'
const trip = { id: 't1', name: 'Alaska', stops: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' }

let trips: TripRow[]
let userDeletedAt: Date | null
let sessions: string[]
let audit: { id: number; createdAt: string }[]
let tripAudits: Params[]

function fakeSql(sql: string, p: Params) {
  const rows = (recordset: unknown[], rowsAffected = [recordset.length]) => ({ recordset, rowsAffected })
  const mine = trips.filter((t) => t.userId === p.userId)
  const target = mine.filter((t) => t.tripId === p.tripId)

  // Trip writes.
  if (sql.includes('DELETE FROM dbo.user_trips')) {
    trips = trips.filter((t) => !target.includes(t))
    return rows([], [target.length])
  }
  const softDelete = sql.includes('UPDATE dbo.user_trips SET deleted_at = SYSUTCDATETIME()')
  if (softDelete || sql.includes('UPDATE dbo.user_trips SET deleted_at = NULL')) {
    const hit = target.filter((t) => (t.deletedAt === null) === softDelete)
    for (const t of hit) t.deletedAt = softDelete ? new Date() : null
    if (hit.length && sql.includes('INSERT INTO dbo.admin_audit')) tripAudits.push({ ...p })
    return rows([{ changed: hit.length }], [hit.length])
  }
  // Trip reads.
  if (sql.startsWith('SELECT trip_id, data, version')) {
    const live = mine.filter((t) => !sql.includes('AND deleted_at IS NULL') || t.deletedAt === null)
    return rows(live.map((t) => ({ trip_id: t.tripId, data: t.data, version: t.version })))
  }
  if (sql.startsWith('SELECT data, version')) {
    return rows(target.filter((t) => !sql.includes('AND deleted_at IS NULL') || t.deletedAt === null))
  }
  if (sql.includes('AS name, deleted_at')) {
    const gone = mine.filter((t) => t.deletedAt !== null)
    return rows(gone.map((t) => ({ trip_id: t.tripId, name: trip.name, deleted_at: t.deletedAt })))
  }
  if (sql.startsWith('SELECT current_trip_id')) return rows([])

  // Audit paging: newest first, newest id first within one timestamp.
  if (sql.includes('FROM dbo.admin_audit a')) {
    const before = p.before as string | null
    const matching = audit
      .filter(
        (a) =>
          before === null ||
          a.createdAt < before ||
          (sql.includes('a.id < @beforeId') && a.createdAt === before && a.id < Number(p.beforeId)),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
    return rows(
      matching.slice(0, p.take as number).map((a) => ({
        id: a.id,
        admin_email: ADMIN.email,
        target_user_id: PAT,
        target_email: 'pat@x.y',
        trip_id: null,
        action: 'view_trips',
        detail: null,
        created_at: a.createdAt,
      })),
    )
  }

  // Users.
  if (sql.includes('UPDATE dbo.users SET deleted_at = NULL')) {
    const changed = userDeletedAt ? 1 : 0
    userDeletedAt = null
    if (changed && sql.includes('DELETE FROM dbo.sessions')) sessions = sessions.filter((s) => sql.includes('WHERE user_id = @id') && s !== p.id)
    return rows([{ changed }])
  }
  if (sql.includes('FROM dbo.users u WHERE')) {
    return rows([
      {
        id: PAT,
        email: 'pat@x.y',
        created_at: new Date('2026-01-01'),
        last_login_at: null,
        disabled_at: null,
        deleted_at: userDeletedAt,
        trip_count: 1,
      },
    ])
  }
  return rows([], [0])
}

function mkReq(body?: unknown) {
  const headers: Record<string, string> = {
    origin: 'https://app.example.com',
    cookie: 'csrf_token=abc',
    'x-csrf-token': 'abc',
  }
  const text = JSON.stringify(body) ?? ''
  return {
    method: 'POST',
    headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
    params: { userId: PAT, tripId: 't1', id: PAT },
    query: new URLSearchParams(),
    json: async () => JSON.parse(text),
    text: async () => text,
  } as never
}

const listedIds = async () => {
  const res = await getTrips(mkReq())
  expect(res.status ?? 200).toBe(200)
  return (res.jsonBody as { trips: { trip: { id: string } }[] }).trips.map((t) => t.trip.id)
}

beforeEach(() => {
  h.run.mockReset().mockImplementation(fakeSql)
  h.requireAdmin.mockResolvedValue(ADMIN)
  h.validateSession.mockResolvedValue({ id: PAT, email: 'pat@x.y', isAdmin: false })
  trips = [{ userId: PAT, tripId: 't1', data: JSON.stringify(trip), version: 2, deletedAt: null }]
  userDeletedAt = null
  sessions = []
  audit = []
  tripAudits = []
})

describe('backlog-sweep-2 API regressions', () => {
  it('B16: a trip the owner deletes can be restored by an admin', async () => {
    expect((await deleteTrip(mkReq())).status ?? 200).toBe(200)
    expect(await listedIds()).toEqual([])

    expect((await adminRestoreUserTrip(mkReq())).status ?? 200).toBe(200)

    expect(await listedIds()).toEqual(['t1'])
  })

  it('binds the acting admin and action to the admin delete and restore audit rows', async () => {
    expect((await adminDeleteUserTrip(mkReq({ confirmName: 'Alaska' }))).status ?? 200).toBe(200)
    expect((await adminRestoreUserTrip(mkReq())).status ?? 200).toBe(200)

    const bound = { adminUserId: ADMIN.id, adminEmail: ADMIN.email, userId: PAT, tripId: 't1' }
    expect(tripAudits).toEqual([
      { ...bound, action: 'delete_trip' },
      { ...bound, action: 'restore_trip' },
    ])
  })

  it("B22: restoring a deleted user removes that user's old sessions", async () => {
    userDeletedAt = new Date()
    sessions = [PAT, 'someone-else']

    expect((await adminRestoreUser(mkReq())).status ?? 200).toBe(200)

    expect(sessions).toEqual(['someone-else'])
  })

  it('B23: paging over identical timestamps returns every audit row once', async () => {
    const createdAt = '2026-03-01T12:00:00.0000000+00:00'
    audit = [1, 2, 3, 4, 5].map((id) => ({ id, createdAt }))
    const repo = createAdminRepository(ADMIN)

    const seen: string[] = []
    let before: string | undefined
    for (let page = 0; page < 5; page++) {
      const result = await repo.listAudit({ before, limit: 2 })
      seen.push(...result.entries.map((e) => e.id))
      if (!result.nextBefore) break
      before = result.nextBefore
    }

    expect(seen).toEqual(['5', '4', '3', '2', '1'])
  })
})
