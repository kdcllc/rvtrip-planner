// Wire shapes of the admin console API, and the schemas of its requests.
import { z } from 'zod'
import type { GetTripsResponse } from './api'
import { PutTripRequestSchema } from './trip'

export const AdminUserStatusSchema = z.enum(['active', 'disabled', 'deleted'])

export const AdminUserSummarySchema = z.object({
  id: z.string(),
  email: z.string(),
  createdAt: z.string(),
  lastLoginAt: z.string().nullable(),
  tripCount: z.number(),
  isAdmin: z.boolean(),
  /** True for the caller and every ADMIN_EMAILS address. */
  isProtected: z.boolean(),
  status: AdminUserStatusSchema,
  deletedAt: z.string().nullable(),
})

/** Includes disabled and soft-deleted users, newest first. */
export const ListAdminUsersResponseSchema = z.object({ users: z.array(AdminUserSummarySchema) })

export const DeleteAdminUserRequestSchema = z.object({ confirmEmail: z.string() })
export const DeleteAdminTripRequestSchema = z.object({ confirmName: z.string() })
export const AdminPutTripRequestSchema = PutTripRequestSchema

export type AdminUserTripsResponse = GetTripsResponse & {
  owner: { id: string; email: string }
  deletedTrips: { id: string; name: string; deletedAt: string }[]
  /**
   * Stored trips that cannot be parsed. To delete one, `confirmName` must equal the stored name
   * when it is non-null, else the trip id.
   */
  unreadableTrips?: { id: string; name: string | null }[]
}

export const AdminInviteCodeSummarySchema = z.object({
  /** Opaque handle (first 16 hex characters of code_hash), never the code itself. */
  id: z.string(),
  email: z.string().nullable(),
  createdAt: z.string(),
  expiresAt: z.string(),
  usedAt: z.string().nullable(),
  usedByEmail: z.string().nullable(),
  revoked: z.boolean(),
  status: z.enum(['pending', 'used', 'expired', 'revoked']),
})

export const ListAdminInviteCodesResponseSchema = z.object({ codes: z.array(AdminInviteCodeSummarySchema) })

export const AdminAuditActionSchema = z.enum([
  'list_users',
  'view_trips',
  'view_trip',
  'edit_trip',
  'delete_trip',
  'restore_trip',
  'disable_user',
  'enable_user',
  'delete_user',
  'restore_user',
  'purge',
  'list_invites',
  'revoke_invite',
])

export const AdminAuditEntrySchema = z.object({
  id: z.string(),
  adminEmail: z.string(),
  targetUserId: z.string().nullable(),
  targetEmail: z.string().nullable(),
  tripId: z.string().nullable(),
  action: AdminAuditActionSchema,
  detail: z.string().nullable(),
  createdAt: z.string(),
})

export const ListAdminAuditResponseSchema = z.object({
  entries: z.array(AdminAuditEntrySchema),
  nextBefore: z.string().nullable(),
})

/** An opaque `createdAt|id` paging cursor; a bare ISO datetime is accepted too. */
const isAuditCursor = (value: string) => {
  const [createdAt, id, ...rest] = value.split('|')
  const at = z.iso.datetime({ offset: true }).safeParse(createdAt)
  return rest.length === 0 && at.success && (id === undefined || /^\d{1,18}$/.test(id))
}

/** Query string of the audit list; `limit` arrives as text. */
export const ListAdminAuditQuerySchema = z.object({
  userId: z.guid().optional(),
  before: z.string().refine(isAuditCursor, 'Invalid cursor').optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
})

export const AdminFuelSeriesSchema = z.object({
  area: z.string(),
  product: z.string(),
  latestWeek: z.string().nullable(),
  fetchedAt: z.string().nullable(),
  stale: z.boolean(),
})

export const AdminSystemStatusSchema = z.object({
  serverTime: z.string(),
  database: z.enum(['ok', 'unavailable']),
  email: z.object({ configured: z.boolean() }),
  fuelPrices: z.object({ configured: z.boolean(), series: z.array(AdminFuelSeriesSchema) }),
})

export type AdminUserStatus = z.infer<typeof AdminUserStatusSchema>
export type AdminUserSummary = z.infer<typeof AdminUserSummarySchema>
export type ListAdminUsersResponse = z.infer<typeof ListAdminUsersResponseSchema>
export type DeleteAdminUserRequest = z.infer<typeof DeleteAdminUserRequestSchema>
export type DeleteAdminTripRequest = z.infer<typeof DeleteAdminTripRequestSchema>
export type AdminPutTripRequest = z.infer<typeof AdminPutTripRequestSchema>
export type AdminInviteCodeSummary = z.infer<typeof AdminInviteCodeSummarySchema>
export type ListAdminInviteCodesResponse = z.infer<typeof ListAdminInviteCodesResponseSchema>
export type AdminAuditAction = z.infer<typeof AdminAuditActionSchema>
export type AdminAuditEntry = z.infer<typeof AdminAuditEntrySchema>
export type ListAdminAuditResponse = z.infer<typeof ListAdminAuditResponseSchema>
export type ListAdminAuditQuery = z.infer<typeof ListAdminAuditQuerySchema>
export type AdminSystemStatus = z.infer<typeof AdminSystemStatusSchema>
