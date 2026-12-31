// GET /api/manage/audit?userId&before&limit: the admin audit log, newest first. Reading it is not audited.
import { app } from '@azure/functions'
import type { HttpRequest, HttpResponseInit } from '@azure/functions'
import { ListAdminAuditQuerySchema } from '../contract/admin'
import type { ListAdminAuditResponse } from '../contract/admin'
import { requireAdmin } from '../shared/admin'
import { createAdminRepository } from '../shared/adminRepository'
import { error, fromException, json } from '../shared/http'

export async function adminListAudit(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const admin = await requireAdmin(req)
    if (!('id' in admin)) return admin
    const parsed = ListAdminAuditQuerySchema.safeParse(Object.fromEntries(req.query))
    if (!parsed.success) return error(400, 'Invalid query', 'INVALID_BODY')
    return json<ListAdminAuditResponse>(await createAdminRepository().listAudit(parsed.data))
  } catch (err) {
    return fromException(err)
  }
}

app.http('adminListAudit', { route: 'manage/audit', methods: ['GET'], authLevel: 'anonymous', handler: adminListAudit })
