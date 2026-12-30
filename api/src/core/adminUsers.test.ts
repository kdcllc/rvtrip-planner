import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listAdminUsers, PURGE_AFTER_MS, restoreUser, setUserDisabled, softDeleteUser } from './adminUsers'
import type { AdminUsersDeps } from './adminUsers'
import type { AdminUserRecord } from './admin'

const ME = '00000000-0000-0000-0000-00000000000a'
const BOSS = '00000000-0000-0000-0000-00000000000b'
const PAT = '00000000-0000-0000-0000-00000000000c'
const NOW = Date.parse('2026-12-01T00:00:00Z')

const rec = (id: string, email: string, over: Partial<AdminUserRecord> = {}): AdminUserRecord => ({
  id,
  email,
  createdAt: '2026-01-01T00:00:00.000Z',
  lastLoginAt: null,
  tripCount: 0,
  status: 'active',
  deletedAt: null,
  ...over,
})

let users: AdminUserRecord[]
const repo = {
  getUser: vi.fn(async (id: string) => users.find((u) => u.id === id) ?? null),
  listUsers: vi.fn(async () => users),
  purgeDeletedBefore: vi.fn(async () => ({ users: 0, trips: 0 })),
  setDisabled: vi.fn(async () => true),
  softDeleteUser: vi.fn(async () => true),
  restoreUser: vi.fn(async () => true),
}
const audit = vi.fn()
const deps = {
  repo,
  callerId: ME,
  isProtectedEmail: (e: string) => e === 'boss@x.y',
  audit,
  now: () => NOW,
} as unknown as AdminUsersDeps
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const changes = () => [repo.setDisabled, repo.softDeleteUser, repo.restoreUser]

beforeEach(() => {
  vi.clearAllMocks()
  users = [rec(ME, 'me@x.y'), rec(BOSS, 'boss@x.y'), rec(PAT, 'pat@x.y')]
})

describe('guardrails', () => {
  it.each([ME, BOSS])('refuses to disable or delete protected account %s', async (id) => {
    const expected = { ok: false, status: 403, code: 'PROTECTED_ACCOUNT' }
    expect(await setUserDisabled(deps, id, true)).toEqual(expected)
    expect(await softDeleteUser(deps, id, users.find((u) => u.id === id)!.email)).toEqual(expected)
    for (const f of [...changes(), audit]) expect(f).not.toHaveBeenCalled()
  })

  it('requires the matching email, ignoring case and spaces', async () => {
    expect(await softDeleteUser(deps, PAT, 'other@x.y')).toMatchObject({ status: 400, code: 'CONFIRMATION_MISMATCH' })
    expect(repo.softDeleteUser).not.toHaveBeenCalled()
    expect(await softDeleteUser(deps, PAT, '  PAT@X.Y ')).toMatchObject({ ok: true })
    expect(audit).toHaveBeenCalledWith('delete_user', { userId: PAT })
  })

  it('answers 404 for unknown and malformed ids', async () => {
    for (const id of ['00000000-0000-0000-0000-0000000000ff', 'nope']) {
      for (const r of [
        await setUserDisabled(deps, id, true),
        await setUserDisabled(deps, id, false),
        await softDeleteUser(deps, id, 'a@b.c'),
        await restoreUser(deps, id),
      ]) {
        expect(r).toMatchObject({ status: 404, code: 'NOT_FOUND' })
      }
    }
    expect(audit).not.toHaveBeenCalled()
  })

  it('restores only before the account is purge-eligible', async () => {
    users = [rec(PAT, 'pat@x.y', { status: 'deleted', deletedAt: ago(PURGE_AFTER_MS) })]
    expect(await restoreUser(deps, PAT)).toMatchObject({ status: 404 })
    expect(repo.restoreUser).not.toHaveBeenCalled()
    users = [rec(PAT, 'pat@x.y', { status: 'deleted', deletedAt: ago(PURGE_AFTER_MS - 1000) })]
    expect(await restoreUser(deps, PAT)).toMatchObject({ ok: true })
    expect(audit).toHaveBeenCalledWith('restore_user', { userId: PAT })
  })

  it('does not apply a change whose audit row cannot be written', async () => {
    audit.mockRejectedValueOnce(new Error('audit down'))
    await expect(setUserDisabled(deps, PAT, true)).rejects.toThrow('audit down')
    expect(repo.setDisabled).not.toHaveBeenCalled()
  })
})

describe('listAdminUsers', () => {
  it('purges with a 30 day cutoff first, audits and flags protected users', async () => {
    const list = await listAdminUsers(deps)
    expect(repo.purgeDeletedBefore).toHaveBeenCalledWith(new Date(NOW - PURGE_AFTER_MS))
    expect(repo.purgeDeletedBefore.mock.invocationCallOrder[0]).toBeLessThan(repo.listUsers.mock.invocationCallOrder[0])
    expect(audit).toHaveBeenCalledWith('list_users')
    expect(list.map((u) => [u.isAdmin, u.isProtected])).toEqual([
      [false, true],
      [true, true],
      [false, false],
    ])
  })
})
