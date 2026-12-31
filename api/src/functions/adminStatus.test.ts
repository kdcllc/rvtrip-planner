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
import { adminStatus } from './adminStatus'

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

describe('admin status route', () => {
  rejects([adminStatus])

  it('reports settings and series staleness', async () => {
    process.env.ACS_CONNECTION_STRING = 'c'
    process.env.ACS_SENDER_ADDRESS = 's'
    h.repo.fuelSeriesFreshness.mockResolvedValue([
      { area: 'a', fetchedAt: new Date().toISOString() },
      { area: 'b', fetchedAt: new Date(Date.now() - 25 * 3_600_000).toISOString() },
    ])
    expect((await adminStatus(mkReq({ method: 'GET' }))).jsonBody).toMatchObject({
      database: 'ok',
      email: { configured: true },
      fuelPrices: { series: [{ stale: false }, { stale: true }] },
    })
  })

  it('answers 200 with database unavailable', async () => {
    delete process.env.ACS_SENDER_ADDRESS
    h.ping.mockRejectedValue(new DatabaseUnavailableError())
    const res = await adminStatus(mkReq({ method: 'GET' }))
    expect(res.status).toBe(200)
    expect(res.jsonBody).toMatchObject({
      database: 'unavailable',
      email: { configured: false },
      fuelPrices: { series: [] },
    })
  })
})
