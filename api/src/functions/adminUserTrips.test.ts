import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  validateSession: vi.fn(),
  admin: { getUser: vi.fn(), insertAudit: vi.fn() },
  trips: {
    listRows: vi.fn(),
    findRow: vi.fn(),
    currentTripId: vi.fn(),
    create: vi.fn(),
    replace: vi.fn(),
    softRemove: vi.fn(),
    restore: vi.fn(),
    listDeleted: vi.fn(),
  },
}))
vi.mock('@azure/functions', () => ({ app: { http: vi.fn() } }))
vi.mock('../shared/db', () => ({ DatabaseUnavailableError: class extends Error {} }))
vi.mock('../shared/admin', () => ({ requireAdmin: h.requireAdmin }))
vi.mock('../shared/session', () => ({ validateSession: h.validateSession }))
vi.mock('../shared/adminRepository', () => ({ createAdminRepository: () => h.admin }))
vi.mock('../shared/tripsRepository', () => ({ tripsRepository: h.trips }))

import {
  adminDeleteUserTrip,
  adminGetUserTrip,
  adminListUserTrips,
  adminPutUserTrip,
  adminRestoreUserTrip,
} from './adminUserTrips'
import { MAX_BODY_BYTES, putTrip } from './trips'

process.env.APP_BASE_URL = 'https://app.example.com'
const ADMIN = { id: '00000000-0000-0000-0000-00000000000a', email: 'a@x.y', isAdmin: true }
const PAT = '00000000-0000-0000-0000-00000000000c'
const trip = { id: 't1', name: 'Alaska', stops: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' }
const row = { tripId: 't1', data: JSON.stringify(trip), version: 2 }
const mutations = [adminPutUserTrip, adminDeleteUserTrip, adminRestoreUserTrip]
const handlers = [adminListUserTrips, adminGetUserTrip, ...mutations]

function mkReq(opts: { userId?: string; csrf?: boolean; body?: unknown } = {}) {
  const headers: Record<string, string> =
    opts.csrf === false
      ? {}
      : { origin: 'https://app.example.com', cookie: 'csrf_token=abc', 'x-csrf-token': 'abc' }
  const text = JSON.stringify(opts.body) ?? ''
  return {
    method: 'POST',
    headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
    params: { userId: opts.userId ?? PAT, tripId: 't1' },
    json: async () => JSON.parse(text),
    text: async () => text,
  } as never
}

beforeEach(() => {
  vi.resetAllMocks()
  h.requireAdmin.mockResolvedValue(ADMIN)
  h.admin.getUser.mockResolvedValue({ id: PAT, email: 'pat@x.y' })
  h.trips.listRows.mockResolvedValue([row])
  h.trips.findRow.mockResolvedValue(row)
  h.trips.listDeleted.mockResolvedValue([])
})

describe('admin user trips routes', () => {
  it.each([401, 403])('passes through %i on all five routes without touching data', async (status) => {
    h.requireAdmin.mockResolvedValue({ status })
    for (const handler of handlers) expect((await handler(mkReq())).status).toBe(status)
    for (const f of [...Object.values(h.admin), ...Object.values(h.trips)]) expect(f).not.toHaveBeenCalled()
  })

  it('requires CSRF on every mutation', async () => {
    for (const handler of mutations) expect((await handler(mkReq({ csrf: false }))).status).toBe(403)
    expect(h.admin.getUser).not.toHaveBeenCalled()
  })

  it('returns 404 NOT_FOUND for an unknown user on all five routes', async () => {
    h.admin.getUser.mockResolvedValue(null)
    const body = { trip, baseVersion: 2, confirmName: 'Alaska' }
    for (const handler of handlers) {
      expect(await handler(mkReq({ body }))).toMatchObject({ status: 404, jsonBody: { code: 'NOT_FOUND' } })
    }
  })

  it('returns the same 409 as the user route on a version conflict', async () => {
    h.validateSession.mockResolvedValue({ id: PAT })
    h.trips.replace.mockResolvedValue(null)
    h.trips.findRow.mockResolvedValue(row)
    const req = () => mkReq({ body: { trip, baseVersion: 1 } })
    const mine = await adminPutUserTrip(req())
    expect(mine.status).toBe(409)
    expect(mine).toEqual(await putTrip(req()))
    // The admin route sees the stale version before writing; only the user route reaches the update.
    expect(h.trips.replace).toHaveBeenCalledTimes(1)
    expect(h.trips.replace).toHaveBeenCalledWith(PAT, 't1', row.data, 1)
    expect(h.admin.insertAudit).not.toHaveBeenCalled()
  })

  it('saves under the target user, and rejects a path/body id mismatch', async () => {
    h.trips.replace.mockResolvedValue(3)
    expect((await adminPutUserTrip(mkReq({ body: { trip, baseVersion: 2 } }))).jsonBody).toEqual({ version: 3 })
    expect(h.trips.replace).toHaveBeenCalledWith(PAT, 't1', row.data, 2)
    const res = await adminPutUserTrip(mkReq({ body: { trip: { ...trip, id: 't2' }, baseVersion: 2 } }))
    expect(res).toMatchObject({ status: 400, jsonBody: { code: 'INVALID_BODY' } })
    expect(h.trips.replace).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['declared', (req: { headers: unknown }) => {
      req.headers = {
        get: (n: string) =>
          ({ 'content-length': String(MAX_BODY_BYTES + 1), origin: 'https://app.example.com', cookie: 'csrf_token=abc', 'x-csrf-token': 'abc' })[n.toLowerCase()] ?? null,
      }
    }],
    ['actual', (req: { text?: unknown }) => {
      req.text = async () => ' '.repeat(MAX_BODY_BYTES + 1)
    }],
  ])('rejects an oversize PUT by %s size with 413', async (_name, enlarge) => {
    const req = mkReq({ body: { trip, baseVersion: 2 } })
    enlarge(req)
    expect(await adminPutUserTrip(req)).toMatchObject({ status: 413, jsonBody: { code: 'PAYLOAD_TOO_LARGE' } })
    expect(h.trips.replace).not.toHaveBeenCalled()
    expect(h.admin.insertAudit).not.toHaveBeenCalled()
  })

  it('lists, refuses to preview and deletes an unreadable trip', async () => {
    h.trips.listRows.mockResolvedValue([{ tripId: 't1', data: '{', version: 1 }])
    h.trips.softRemove.mockResolvedValue(true)
    expect((await adminListUserTrips(mkReq())).jsonBody).toMatchObject({
      trips: [],
      unreadableTrips: [{ id: 't1', name: null }],
    })
    expect(await adminGetUserTrip(mkReq())).toMatchObject({ status: 422, jsonBody: { code: 'UNREADABLE_TRIP' } })
    expect((await adminDeleteUserTrip(mkReq({ body: { confirmName: 't1' } }))).status).toBe(200)
  })

  it('soft-deletes after a typed confirmation and writes the audit row', async () => {
    h.trips.softRemove.mockResolvedValue(true)
    const wrong = await adminDeleteUserTrip(mkReq({ body: { confirmName: 'x' } }))
    expect(wrong).toMatchObject({ status: 400, jsonBody: { code: 'CONFIRMATION_MISMATCH' } })
    expect((await adminDeleteUserTrip(mkReq({ body: { confirmName: 'Alaska' } }))).status).toBe(200)
    expect(h.trips.softRemove.mock.calls).toEqual([
      [PAT, 't1', { adminUserId: ADMIN.id, adminEmail: ADMIN.email, action: 'delete_trip' }],
    ])
    expect(h.admin.insertAudit).not.toHaveBeenCalled()
  })

  it('restores a deleted trip and writes the audit row', async () => {
    h.trips.listDeleted.mockResolvedValue([{ tripId: 't1', name: 'Alaska', deletedAt: '2026-02-01' }])
    h.trips.restore.mockResolvedValue(true)
    expect((await adminRestoreUserTrip(mkReq())).status).toBe(200)
    expect(h.trips.restore).toHaveBeenCalledWith(PAT, 't1', {
      adminUserId: ADMIN.id,
      adminEmail: ADMIN.email,
      action: 'restore_trip',
    })
    expect(h.admin.insertAudit).not.toHaveBeenCalled()
  })
})
