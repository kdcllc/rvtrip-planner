import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  revokeSessions: vi.fn(),
  ping: vi.fn(),
  repo: {
    listUsers: vi.fn(),
    getUser: vi.fn(),
    setDisabled: vi.fn(),
    softDeleteUser: vi.fn(),
    restoreUser: vi.fn(),
    purgeDeletedBefore: vi.fn(),
    listInviteCodes: vi.fn(),
    revokeInviteCode: vi.fn(),
    insertAudit: vi.fn(),
    listAudit: vi.fn(),
    fuelSeriesFreshness: vi.fn(),
  },
}))
vi.mock('@azure/functions', () => ({ app: { http: vi.fn() } }))
vi.mock('../shared/db', () => ({ DatabaseUnavailableError: class extends Error {} }))
vi.mock('../shared/admin', () => ({ requireAdmin: h.requireAdmin }))
vi.mock('../shared/session', () => ({ revokeAllSessionsForUser: h.revokeSessions }))
vi.mock('../shared/adminRepository', () => ({ createAdminRepository: () => h.repo, pingDatabase: h.ping }))

import { DatabaseUnavailableError } from '../shared/db'
import { adminDeleteUser, adminDisableUser, adminEnableUser, adminListUsers, adminRestoreUser } from './adminUsers'

process.env.APP_BASE_URL = 'https://app.example.com'
const ADMIN = { id: '00000000-0000-0000-0000-00000000000a', email: 'a@x.y', isAdmin: true }

function mkReq(opts: { id?: string; method?: string; csrf?: boolean; body?: unknown; query?: string } = {}) {
  const headers: Record<string, string> =
    opts.csrf === false
      ? {}
      : { origin: 'https://app.example.com', cookie: 'csrf_token=abc', 'x-csrf-token': 'abc' }
  return {
    method: opts.method ?? 'POST',
    headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
    params: { id: opts.id },
    query: new URLSearchParams(opts.query),
    json: async () => opts.body,
  } as never
}

beforeEach(() => {
  vi.resetAllMocks()
  h.requireAdmin.mockResolvedValue(ADMIN)
})

const rejects = (handlers: Array<(req: never) => Promise<{ status?: number }>>) => {
  it.each([401, 403])('passes through %i on every route without touching data', async (status) => {
    h.requireAdmin.mockResolvedValue({ status })
    for (const handler of handlers) expect((await handler(mkReq())).status).toBe(status)
    for (const f of Object.values(h.repo)) expect(f).not.toHaveBeenCalled()
  })
}

const PAT = '00000000-0000-0000-0000-00000000000c'
const pat = { id: PAT, email: 'pat@x.y', status: 'active', deletedAt: null }
const mutations = [adminDisableUser, adminEnableUser, adminDeleteUser, adminRestoreUser]
const del = (body: unknown) => adminDeleteUser(mkReq({ id: PAT, method: 'DELETE', body }))

describe('admin users routes', () => {
  rejects([adminListUsers, ...mutations])

  beforeEach(() => {
    h.repo.getUser.mockResolvedValue(pat)
    h.repo.setDisabled.mockResolvedValue(true)
    h.repo.softDeleteUser.mockResolvedValue(true)
  })

  it('requires CSRF on every mutation', async () => {
    for (const handler of mutations) expect((await handler(mkReq({ id: PAT, csrf: false }))).status).toBe(403)
    expect(h.repo.getUser).not.toHaveBeenCalled()
  })

  it('lists users after purging', async () => {
    h.repo.listUsers.mockResolvedValue([pat])
    const res = await adminListUsers(mkReq({ method: 'GET' }))
    expect(res.status).toBe(200)
    expect(h.repo.purgeDeletedBefore).toHaveBeenCalled()
    expect(h.repo.insertAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'list_users' }))
  })

  it('revokes sessions on disable and delete, with audit rows', async () => {
    expect((await adminDisableUser(mkReq({ id: PAT }))).status).toBe(200)
    expect((await del({ confirmEmail: 'pat@x.y' })).status).toBe(200)
    expect(h.revokeSessions.mock.calls).toEqual([[PAT], [PAT]])
    expect(h.repo.setDisabled.mock.calls[0][2]).toMatchObject({ action: 'disable_user', targetUserId: PAT })
    expect(h.repo.softDeleteUser.mock.calls[0][1]).toMatchObject({ action: 'delete_user', targetUserId: PAT })
    expect(h.repo.insertAudit).not.toHaveBeenCalled()
  })

  it('rejects a bad body and a wrong confirmation', async () => {
    expect((await del({})).jsonBody).toMatchObject({ code: 'INVALID_BODY' })
    expect((await del({ confirmEmail: 'no@x.y' })).jsonBody).toMatchObject({ code: 'CONFIRMATION_MISMATCH' })
    expect(h.repo.softDeleteUser).not.toHaveBeenCalled()
    expect(h.revokeSessions).not.toHaveBeenCalled()
  })

  it('fails with 500, writing no audit row, when the change throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.repo.setDisabled.mockRejectedValue(new Error('x'))
    expect((await adminDisableUser(mkReq({ id: PAT }))).status).toBe(500)
    expect(h.repo.insertAudit).not.toHaveBeenCalled()
    expect(h.revokeSessions).not.toHaveBeenCalled()
  })

  it('a delete retried after failed session revocation succeeds and revokes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.revokeSessions.mockRejectedValueOnce(new Error('x'))
    expect((await del({ confirmEmail: 'pat@x.y' })).status).toBe(500)
    h.repo.getUser.mockResolvedValue({ ...pat, status: 'deleted', deletedAt: new Date().toISOString() })
    expect((await del({ confirmEmail: 'pat@x.y' })).status).toBe(200)
    expect(h.revokeSessions).toHaveBeenCalledTimes(2)
    expect(h.repo.softDeleteUser).toHaveBeenCalledTimes(1)
  })

  it('maps a paused database to 503', async () => {
    h.repo.getUser.mockRejectedValue(new DatabaseUnavailableError())
    expect((await adminEnableUser(mkReq({ id: PAT }))).status).toBe(503)
  })
})
