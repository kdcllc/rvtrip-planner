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

import { adminListAudit } from './adminAudit'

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

describe('admin audit route', () => {
  rejects([adminListAudit])

  it('parses the query and does not audit the read', async () => {
    h.repo.listAudit.mockResolvedValue({ entries: [], nextBefore: null })
    expect((await adminListAudit(mkReq({ method: 'GET', query: 'limit=10' }))).status).toBe(200)
    expect(h.repo.listAudit).toHaveBeenCalledWith({ limit: 10 })
    expect(h.repo.insertAudit).not.toHaveBeenCalled()
  })

  it('rejects a bad query', async () => {
    const res = await adminListAudit(mkReq({ method: 'GET', query: 'limit=0' }))
    expect(res.status).toBe(400)
    expect(res.jsonBody).toMatchObject({ code: 'INVALID_BODY' })
  })
})
