// Admin view of issued invite codes (by handle, never the code).
//   GET  /api/manage/invite-codes
//   POST /api/manage/invite-codes/{id}/revoke
import { app } from '@azure/functions'
import type { HttpRequest, HttpResponseInit } from '@azure/functions'
import type { ListAdminInviteCodesResponse } from '../contract/admin'
import { auditEntry } from '../core/adminUsers'
import { requireAdmin } from '../shared/admin'
import { recordAdminAudit } from '../shared/adminAudit'
import { createAdminRepository } from '../shared/adminRepository'
import { csrfGuard, error, fromException, json } from '../shared/http'

const notFound = () => error(404, 'Invite code not found', 'NOT_FOUND')
const alreadyUsed = () => error(409, 'Invite code is no longer active', 'INVITE_ALREADY_USED')

export async function adminListInviteCodes(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const admin = await requireAdmin(req)
    if (!('id' in admin)) return admin
    const repo = createAdminRepository()
    const codes = await repo.listInviteCodes()
    await recordAdminAudit(repo, admin, 'list_invites')
    return json<ListAdminInviteCodesResponse>({ codes })
  } catch (err) {
    return fromException(err)
  }
}

export async function adminRevokeInviteCode(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const admin = await requireAdmin(req)
    if (!('id' in admin)) return admin
    const denied = csrfGuard(req)
    if (denied) return denied
    const repo = createAdminRepository()
    const handle = req.params.id ?? ''
    const code = (await repo.listInviteCodes()).find((c) => c.id === handle)
    if (!code) return notFound()
    if (code.status !== 'pending') return alreadyUsed()
    // The repository writes the audit row in the same transaction, only if the code is revoked.
    const audit = auditEntry(admin, 'revoke_invite', { detail: `invite=${handle}` })
    const outcome = await repo.revokeInviteCode(handle, audit)
    if (outcome === 'not_found') return notFound()
    if (outcome === 'already_used') return alreadyUsed()
    return json({ ok: true })
  } catch (err) {
    return fromException(err)
  }
}

app.http('adminListInviteCodes', {
  route: 'manage/invite-codes',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: adminListInviteCodes,
})
app.http('adminRevokeInviteCode', {
  route: 'manage/invite-codes/{id}/revoke',
  methods: ['POST'],
  authLevel: 'anonymous',
  handler: adminRevokeInviteCode,
})
