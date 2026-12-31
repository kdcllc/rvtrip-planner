// The AdminRepository port: storage behind the admin console. Every method acts across users.
import type {
  AdminAuditEntry,
  AdminInviteCodeSummary,
  AdminSystemStatus,
  AdminUserSummary,
  ListAdminAuditQuery,
  ListAdminAuditResponse,
} from '../contract/admin'

/** A stored user. Admin and protected flags come from configuration and the caller, not storage. */
export type AdminUserRecord = Omit<AdminUserSummary, 'isAdmin' | 'isProtected'>

/** An audit row to write; the target email is resolved when the log is read. */
export type NewAdminAuditEntry = Omit<AdminAuditEntry, 'id' | 'createdAt' | 'targetEmail'> & { adminUserId: string }

/** A stored fuel price series; staleness is decided by the caller. */
export type FuelSeriesFreshness = Omit<AdminSystemStatus['fuelPrices']['series'][number], 'stale'>

export interface AdminRepository {
  /** Includes disabled and soft-deleted users, newest first. */
  listUsers(): Promise<AdminUserRecord[]>
  getUser(id: string): Promise<AdminUserRecord | null>
  /** False when no such user. */
  setDisabled(id: string, disabled: boolean): Promise<boolean>
  /** False when no such user or already deleted. */
  softDeleteUser(id: string): Promise<boolean>
  /** False when no such deleted user. */
  restoreUser(id: string): Promise<boolean>
  /** Permanently removes users and trips soft-deleted before `cutoff`. */
  purgeDeletedBefore(cutoff: Date): Promise<{ users: number; trips: number }>
  listInviteCodes(): Promise<AdminInviteCodeSummary[]>
  revokeInviteCode(handle: string): Promise<'revoked' | 'not_found' | 'already_used'>
  insertAudit(entry: NewAdminAuditEntry): Promise<void>
  listAudit(query: ListAdminAuditQuery): Promise<ListAdminAuditResponse>
  fuelSeriesFreshness(): Promise<FuelSeriesFreshness[]>
}
