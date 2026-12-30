import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('./db', () => ({
  query: h.query,
  sql: { UniqueIdentifier: {}, Bit: {}, Int: {}, DateTimeOffset: {}, NVarChar: () => ({}), Char: () => ({}) },
}))

import { createAdminRepository } from './adminRepository'

const repo = createAdminRepository({ id: 'a', email: 'a@x.y', isAdmin: true })

beforeEach(() => h.query.mockReset())

describe('adminRepository', () => {
  it('purges dependants in one transaction and audits inside it', async () => {
    h.query.mockResolvedValue({ recordset: [{ users: 1, trips: 2 }] })
    const cutoff = new Date('2026-01-01T00:00:00Z')
    expect(await repo.purgeDeletedBefore(cutoff)).toEqual({ users: 1, trips: 2 })
    expect(h.query).toHaveBeenCalledTimes(1)
    const [text, params] = h.query.mock.calls[0]
    for (const part of [
      'BEGIN TRAN',
      'dbo.sessions',
      'dbo.password_reset_tokens',
      'dbo.trips',
      'dbo.user_trips',
      'dbo.vehicle_profiles',
      'used_by_user_id = NULL',
      'DELETE FROM dbo.users',
      'dbo.admin_audit',
      '@users > 0 OR @trips > 0',
      'COMMIT',
    ]) {
      expect(text).toContain(part)
    }
    expect(params.cutoff.value).toBe(cutoff)
    expect(params.adminUserId.value).toBe('a')
  })

  it('counts only non-deleted trips and derives the user status', async () => {
    const base = { email: 'e', created_at: new Date(0), last_login_at: null, disabled_at: null, deleted_at: null }
    h.query.mockResolvedValue({
      recordset: [
        { ...base, id: '1', trip_count: 2 },
        { ...base, id: '2', trip_count: 0, disabled_at: new Date(0), deleted_at: new Date(0) },
      ],
    })
    const users = await repo.listUsers()
    expect(users.map((u) => u.status)).toEqual(['active', 'deleted'])
    expect(h.query.mock.calls[0][0]).toContain('t.deleted_at IS NULL')
  })

  it('derives invite status', async () => {
    const base = { email: null, created_at: new Date(0), used_at: null, revoked: false, used_by_email: null }
    const future = new Date(Date.now() + 60_000)
    h.query.mockResolvedValue({
      recordset: [
        { ...base, id: 'p', expires_at: future },
        { ...base, id: 'u', expires_at: future, used_at: new Date(0) },
        { ...base, id: 'r', expires_at: future, revoked: true },
        { ...base, id: 'e', expires_at: new Date(0) },
      ],
    })
    expect((await repo.listInviteCodes()).map((c) => c.status)).toEqual(['pending', 'used', 'revoked', 'expired'])
  })

  it('pages the audit log', async () => {
    const row = (id: number) => ({ id, created_at: `2026-01-0${id}T00:00:00.0000000Z`, action: 'purge' })
    h.query.mockResolvedValue({ recordset: [row(3), row(2), row(1)] })
    const page = await repo.listAudit({ limit: 2 })
    expect(page.entries.map((e) => e.id)).toEqual(['3', '2'])
    expect(page.nextBefore).toBe('2026-01-02T00:00:00.0000000Z')
    expect((await repo.listAudit({ limit: 3 })).nextBefore).toBeNull()
  })
})
