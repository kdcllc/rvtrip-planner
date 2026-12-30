// Writes one admin_audit row per admin action.
import type { AdminRepository } from '../core/admin'
import type { AdminAuditAction } from '../contract/admin'
import type { ApiUser } from './types'

/** Actions that change nothing: a failed audit insert must not fail them. */
const READ_ACTIONS: ReadonlySet<AdminAuditAction> = new Set(['list_users', 'view_trips', 'view_trip', 'list_invites'])

export type AuditTarget = { userId?: string; tripId?: string; detail?: string }

/**
 * For a mutating action a failed insert throws, so call this BEFORE applying the change.
 * For a read action the failure is only logged (error name, no data).
 */
export async function recordAdminAudit(
  repo: Pick<AdminRepository, 'insertAudit'>,
  admin: ApiUser,
  action: AdminAuditAction,
  target: AuditTarget = {},
): Promise<void> {
  try {
    await repo.insertAudit({
      adminUserId: admin.id,
      adminEmail: admin.email,
      action,
      targetUserId: target.userId ?? null,
      tripId: target.tripId ?? null,
      detail: target.detail ?? null,
    })
  } catch (err) {
    console.error(`Admin audit insert failed (${action}):`, err instanceof Error ? err.name : 'Error')
    if (!READ_ACTIONS.has(action)) throw err
  }
}
