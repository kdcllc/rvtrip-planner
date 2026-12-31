// Admin account management.
//   GET    /api/manage/users                 list (purges accounts deleted 30+ days ago first)
//   POST   /api/manage/users/{id}/disable    also /enable and /restore
//   DELETE /api/manage/users/{id}            soft delete, body { confirmEmail }
import { app } from '@azure/functions'
import type { HttpRequest, HttpResponseInit } from '@azure/functions'
import { DeleteAdminUserRequestSchema } from '../contract/admin'
import type { ListAdminUsersResponse } from '../contract/admin'
import { listAdminUsers, restoreUser, setUserDisabled, softDeleteUser } from '../core/adminUsers'
import type { AdminUserResult, AdminUsersDeps } from '../core/adminUsers'
import { requireAdmin } from '../shared/admin'
import { recordAdminAudit } from '../shared/adminAudit'
import { isAdminEmail } from '../shared/adminEmails'
import { createAdminRepository } from '../shared/adminRepository'
import { csrfGuard, error, fromException, json } from '../shared/http'
import { revokeAllSessionsForUser } from '../shared/session'
import type { ApiUser } from '../shared/types'

const MESSAGES = {
  CONFIRMATION_MISMATCH: 'Confirmation does not match',
  PROTECTED_ACCOUNT: 'This account is protected',
  NOT_FOUND: 'User not found',
} as const

function depsFor(admin: ApiUser): AdminUsersDeps {
  const repo = createAdminRepository(admin)
  return {
    repo,
    callerId: admin.id,
    callerEmail: admin.email,
    isProtectedEmail: isAdminEmail,
    audit: (action) => recordAdminAudit(repo, admin, action),
  }
}

const respond = (result: AdminUserResult) =>
  result.ok ? json(result.user) : error(result.status, MESSAGES[result.code], result.code)

export async function adminListUsers(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const admin = await requireAdmin(req)
    if (!('id' in admin)) return admin
    return json<ListAdminUsersResponse>({ users: await listAdminUsers(depsFor(admin)) })
  } catch (err) {
    return fromException(err)
  }
}

type Action = (deps: AdminUsersDeps, id: string, req: HttpRequest) => Promise<HttpResponseInit>

function mutation(action: Action) {
  return async (req: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const admin = await requireAdmin(req)
      if (!('id' in admin)) return admin
      const denied = csrfGuard(req)
      if (denied) return denied
      return await action(depsFor(admin), req.params.id ?? '', req)
    } catch (err) {
      return fromException(err)
    }
  }
}

export const adminDisableUser = mutation(async (deps, id) => {
  const result = await setUserDisabled(deps, id, true)
  if (result.ok) await revokeAllSessionsForUser(id)
  return respond(result)
})

export const adminEnableUser = mutation(async (deps, id) => respond(await setUserDisabled(deps, id, false)))

export const adminDeleteUser = mutation(async (deps, id, req) => {
  const body = DeleteAdminUserRequestSchema.safeParse(await req.json().catch(() => undefined))
  if (!body.success) return error(400, 'Invalid request body', 'INVALID_BODY')
  const result = await softDeleteUser(deps, id, body.data.confirmEmail)
  if (result.ok) await revokeAllSessionsForUser(id)
  return respond(result)
})

export const adminRestoreUser = mutation(async (deps, id) => respond(await restoreUser(deps, id)))

const anonymous = 'anonymous' as const
app.http('adminListUsers', { route: 'manage/users', methods: ['GET'], authLevel: anonymous, handler: adminListUsers })
app.http('adminDisableUser', {
  route: 'manage/users/{id}/disable',
  methods: ['POST'],
  authLevel: anonymous,
  handler: adminDisableUser,
})
app.http('adminEnableUser', {
  route: 'manage/users/{id}/enable',
  methods: ['POST'],
  authLevel: anonymous,
  handler: adminEnableUser,
})
app.http('adminDeleteUser', {
  route: 'manage/users/{id}',
  methods: ['DELETE'],
  authLevel: anonymous,
  handler: adminDeleteUser,
})
app.http('adminRestoreUser', {
  route: 'manage/users/{id}/restore',
  methods: ['POST'],
  authLevel: anonymous,
  handler: adminRestoreUser,
})
