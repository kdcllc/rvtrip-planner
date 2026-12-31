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

import { adminListInviteCodes, adminRevokeInviteCode } from './adminInviteCodes'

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

const revoke = (id: string) => adminRevokeInviteCode(mkReq({ id }))

describe('admin invite code routes', () => {
  rejects([adminListInviteCodes, adminRevokeInviteCode])

  beforeEach(() => {
    h.repo.listInviteCodes.mockResolvedValue([
      { id: 'live', status: 'pending' },
      { id: 'old', status: 'expired' },
    ])
    h.repo.revokeInviteCode.mockResolvedValue('revoked')
  })

  it('lists and audits, still succeeding when the audit fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.repo.insertAudit.mockRejectedValue(new Error('x'))
    expect((await adminListInviteCodes(mkReq({ method: 'GET' }))).status).toBe(200)
    expect(h.repo.insertAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'list_invites' }))
  })

  it('revokes a live code; 404 unknown, 409 inactive', async () => {
    expect((await revoke('nope')).status).toBe(404)
    expect((await revoke('old')).jsonBody).toMatchObject({ code: 'INVITE_ALREADY_USED' })
    expect(h.repo.revokeInviteCode).not.toHaveBeenCalled()
    expect((await revoke('live')).status).toBe(200)
    expect(h.repo.revokeInviteCode).toHaveBeenCalledWith('live', expect.objectContaining({ action: 'revoke_invite' }))
    expect(h.repo.insertAudit).not.toHaveBeenCalled()
  })

  it.each([
    ['already_used', 409],
    ['not_found', 404],
  ])('writes no audit row of its own when the revoke loses a race (%s)', async (outcome, status) => {
    h.repo.revokeInviteCode.mockResolvedValue(outcome)
    expect((await revoke('live')).status).toBe(status)
    expect(h.repo.insertAudit).not.toHaveBeenCalled()
  })

  it('requires CSRF and fails when the audited revoke fails', async () => {
    expect((await adminRevokeInviteCode(mkReq({ id: 'live', csrf: false }))).status).toBe(403)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.repo.revokeInviteCode.mockRejectedValue(new Error('x'))
    expect((await revoke('live')).status).toBe(500)
    expect(h.repo.insertAudit).not.toHaveBeenCalled()
  })
})
