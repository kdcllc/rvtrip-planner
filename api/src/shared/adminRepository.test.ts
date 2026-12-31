import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('./db', () => ({
  query: h.query,
  sql: { UniqueIdentifier: {}, Bit: {}, Int: {}, BigInt: {}, DateTimeOffset: {}, NVarChar: () => ({}), Char: () => ({}) },
}))

import { createAdminRepository } from './adminRepository'

const repo = createAdminRepository({ id: 'a', email: 'a@x.y', isAdmin: true })

beforeEach(() => {
  h.query.mockReset() // braces: a returned mock would be called as a teardown
})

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
    expect(page.nextBefore).toBe('2026-01-02T00:00:00.0000000Z|2')
    expect((await repo.listAudit({ limit: 3 })).nextBefore).toBeNull()
  })

  it('pages rows sharing a timestamp exactly once', async () => {
    const at = '2026-01-01T00:00:00.0000000Z'
    const table = [3, 2, 1].map((id) => ({ id, created_at: at, action: 'purge' }))
    // Applies the cursor the way the statement does, driven by the bound parameters.
    h.query.mockImplementation(async (text: string, p: Record<string, { value: unknown }>) => {
      expect(text).toContain('a.created_at = CAST(@before AS datetimeoffset) AND a.id < @beforeId')
      expect(text).toContain('ORDER BY a.created_at DESC, a.id DESC')
      const before = p.before.value as string | null
      const beforeId = p.beforeId?.value as string | null
      const rows = table.filter(
        (r) => before === null || r.created_at < before || (r.created_at === before && r.id < Number(beforeId ?? 0)),
      )
      return { recordset: rows.slice(0, p.take.value as number) }
    })
    const first = await repo.listAudit({ limit: 2 })
    expect(first.nextBefore).toBe(`${at}|2`)
    const second = await repo.listAudit({ limit: 2, before: first.nextBefore! })
    expect([...first.entries, ...second.entries].map((e) => e.id)).toEqual(['3', '2', '1'])
    expect(second.nextBefore).toBeNull()
  })

  const audit = {
    adminUserId: 'a',
    adminEmail: 'a@x.y',
    action: 'restore_user',
    targetUserId: 'u',
    tripId: null,
    detail: null,
  } as const

  it.each([
    ['setDisabled', () => repo.setDisabled('u', true, audit)],
    ['softDeleteUser', () => repo.softDeleteUser('u', audit)],
    ['restoreUser', () => repo.restoreUser('u', audit)],
    ['revokeInviteCode', () => repo.revokeInviteCode('h', audit)],
  ])('%s audits in the same transaction, only when a row changed', async (_name, run) => {
    h.query.mockResolvedValue({ recordset: [{ changed: 1, outcome: 'revoked' }] })
    await run()
    expect(h.query).toHaveBeenCalledTimes(1)
    const [text, params] = h.query.mock.calls[0]
    const order = ['SET XACT_ABORT ON', 'BEGIN TRAN', 'UPDATE ', 'IF @changed > 0', 'INSERT INTO dbo.admin_audit', 'COMMIT']
    const positions = order.map((part) => text.indexOf(part))
    expect(positions).not.toContain(-1)
    expect(positions).toEqual([...positions].sort((x, y) => x - y))
    expect(params.action.value).toBe('restore_user')
  })

  it('restoring removes the sessions in the same transaction', async () => {
    h.query.mockResolvedValue({ recordset: [{ changed: 1 }] })
    expect(await repo.restoreUser('u', audit)).toBe(true)
    const text = h.query.mock.calls[0][0] as string
    const at = text.indexOf('DELETE FROM dbo.sessions WHERE user_id = @id')
    expect(at).toBeGreaterThan(text.indexOf('IF @changed > 0'))
    expect(at).toBeLessThan(text.indexOf('COMMIT'))
    h.query.mockResolvedValue({ recordset: [{ changed: 0 }] })
    expect(await repo.restoreUser('u', audit)).toBe(false)
  })
})
