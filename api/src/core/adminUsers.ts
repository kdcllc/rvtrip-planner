// Account administration and its guardrails. Pure: storage, the protected-email check and the
// audit writer are injected.
import type { AdminAuditAction, AdminUserSummary } from '../contract/admin'
import type { AdminRepository, AdminUserRecord, NewAdminAuditEntry } from './admin'

export const PURGE_AFTER_MS = 30 * 24 * 60 * 60 * 1000

/**
 * Changes that write their audit row in the same transaction: a row appears only for a change that
 * happened, and a change whose row cannot be written is rolled back. Return values match AdminRepository.
 */
export type AuditedAdminRepository = Omit<
  AdminRepository,
  'setDisabled' | 'softDeleteUser' | 'restoreUser' | 'revokeInviteCode'
> & {
  setDisabled(id: string, disabled: boolean, audit?: NewAdminAuditEntry): Promise<boolean>
  softDeleteUser(id: string, audit?: NewAdminAuditEntry): Promise<boolean>
  /** Also removes the user's sessions, in the same transaction. */
  restoreUser(id: string, audit?: NewAdminAuditEntry): Promise<boolean>
  revokeInviteCode(handle: string, audit?: NewAdminAuditEntry): Promise<'revoked' | 'not_found' | 'already_used'>
}

export function auditEntry(
  admin: { id: string; email: string },
  action: AdminAuditAction,
  target: { userId?: string; detail?: string } = {},
): NewAdminAuditEntry {
  return {
    adminUserId: admin.id,
    adminEmail: admin.email,
    action,
    targetUserId: target.userId ?? null,
    tripId: null,
    detail: target.detail ?? null,
  }
}

export type AdminUsersDeps = {
  repo: AuditedAdminRepository
  callerId: string
  callerEmail: string
  isProtectedEmail(email: string): boolean
  /** Records a read action. */
  audit(action: AdminAuditAction): Promise<void>
  now?: () => number
}

export type AdminUserFailure = {
  ok: false
  status: 400 | 403 | 404
  code: 'CONFIRMATION_MISMATCH' | 'PROTECTED_ACCOUNT' | 'NOT_FOUND'
}
export type AdminUserResult = { ok: true; user: AdminUserSummary } | AdminUserFailure

const NOT_FOUND: AdminUserFailure = { ok: false, status: 404, code: 'NOT_FOUND' }
const PROTECTED: AdminUserFailure = { ok: false, status: 403, code: 'PROTECTED_ACCOUNT' }
const MISMATCH: AdminUserFailure = { ok: false, status: 400, code: 'CONFIRMATION_MISMATCH' }
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

function toSummary(deps: AdminUsersDeps, record: AdminUserRecord): AdminUserSummary {
  const isAdmin = deps.isProtectedEmail(record.email)
  return { ...record, isAdmin, isProtected: isAdmin || sameId(record.id, deps.callerId) }
}

async function find(deps: AdminUsersDeps, id: string): Promise<AdminUserRecord | null> {
  return GUID.test(id) ? deps.repo.getUser(id) : null
}

/** Change (audited in the same transaction), then re-read. */
async function apply(
  deps: AdminUsersDeps,
  id: string,
  action: AdminAuditAction,
  change: (audit: NewAdminAuditEntry) => Promise<boolean>,
): Promise<AdminUserResult> {
  const audit = auditEntry({ id: deps.callerId, email: deps.callerEmail }, action, { userId: id })
  if (!(await change(audit))) return NOT_FOUND
  const after = await deps.repo.getUser(id)
  return after ? { ok: true, user: toSummary(deps, after) } : NOT_FOUND
}

export async function listAdminUsers(deps: AdminUsersDeps): Promise<AdminUserSummary[]> {
  await deps.repo.purgeDeletedBefore(new Date((deps.now ?? Date.now)() - PURGE_AFTER_MS))
  const users = await deps.repo.listUsers()
  await deps.audit('list_users')
  return users.map((u) => toSummary(deps, u))
}

export async function setUserDisabled(deps: AdminUsersDeps, id: string, disabled: boolean): Promise<AdminUserResult> {
  const user = await find(deps, id)
  if (!user) return NOT_FOUND
  if (disabled && toSummary(deps, user).isProtected) return PROTECTED
  return apply(deps, id, disabled ? 'disable_user' : 'enable_user', (audit) =>
    deps.repo.setDisabled(id, disabled, audit),
  )
}

export async function softDeleteUser(deps: AdminUsersDeps, id: string, confirmEmail: string): Promise<AdminUserResult> {
  const user = await find(deps, id)
  if (!user) return NOT_FOUND
  if (toSummary(deps, user).isProtected) return PROTECTED
  if (confirmEmail.trim().toLowerCase() !== user.email.trim().toLowerCase()) return MISMATCH
  // Already deleted: succeed with no write, so a retry can still revoke the sessions.
  if (user.status === 'deleted') return { ok: true, user: toSummary(deps, user) }
  return apply(deps, id, 'delete_user', (audit) => deps.repo.softDeleteUser(id, audit))
}

export async function restoreUser(deps: AdminUsersDeps, id: string): Promise<AdminUserResult> {
  const user = await find(deps, id)
  if (!user?.deletedAt) return NOT_FOUND
  if (Date.parse(user.deletedAt) <= (deps.now ?? Date.now)() - PURGE_AFTER_MS) return NOT_FOUND
  return apply(deps, id, 'restore_user', (audit) => deps.repo.restoreUser(id, audit))
}
