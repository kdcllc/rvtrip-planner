import type {
  AdminInviteRequest,
  AdminSystemStatus,
  AdminUserSummary,
  AdminUserTripsResponse,
  CreateAdminInvite,
  DeleteAdminTripRequest,
  DeleteAdminUserRequest,
  DeleteTripResponse,
  InviteActionResponse,
  InviteSentResponse,
  ListAdminAuditQuery,
  ListAdminAuditResponse,
  ListAdminInviteCodesResponse,
  ListAdminUsersResponse,
  ListInviteRequestsResponse,
  TestEmailResponse,
  VersionedTrip,
} from '../../types/api'
import type { ApiResult } from '../../types/auth'
import { TEST_EMAIL_COOLDOWN_SECONDS } from '../../types/api'
import { apiGet, apiPost, apiRequest } from '../auth/apiClient'

type AdminFailure =
  | { kind: 'forbidden' }
  | { kind: 'session-expired' }
  | { kind: 'conflict'; message: string }
  | { kind: 'database-waking' }
  | { kind: 'error'; message: string }

export type ListInviteRequestsResult = { kind: 'ok'; requests: AdminInviteRequest[] } | AdminFailure

export type InviteActionResult = { kind: 'ok'; request: AdminInviteRequest } | AdminFailure

export type InviteSentResult =
  | {
      kind: 'sent'
      request: AdminInviteRequest
      inviteLink: string
      emailSent: boolean
    }
  | AdminFailure

export type TestEmailResult =
  | { kind: 'sent'; sentTo: string; sender: string }
  | { kind: 'rate-limited'; retryAfterSeconds: number }
  | { kind: 'email-failed'; message: string }
  | AdminFailure

const toFailure = (result: Exclude<ApiResult<unknown>, { kind: 'success' }>): AdminFailure => {
  switch (result.kind) {
    case 'database-waking':
      return { kind: 'database-waking' }
    case 'auth-failure':
      return result.status === 403 ? { kind: 'forbidden' } : { kind: 'session-expired' }
    case 'validation-failure':
      return result.status === 409
        ? { kind: 'conflict', message: result.error }
        : { kind: 'error', message: result.error }
    case 'error':
      return { kind: 'error', message: result.error }
  }
}

/** List invite requests (GET /api/manage/invite-requests). */
export async function listInviteRequests(): Promise<ListInviteRequestsResult> {
  const result = await apiGet<ListInviteRequestsResponse>('/api/manage/invite-requests')
  if (result.kind !== 'success') return toFailure(result)
  if (!result.data || !Array.isArray(result.data.requests)) {
    return { kind: 'error', message: 'Invalid response' }
  }
  return { kind: 'ok', requests: result.data.requests }
}

const decline = async (id: string): Promise<InviteActionResult> => {
  const result = await apiPost<InviteActionResponse>(
    `/api/manage/invite-requests/${encodeURIComponent(id)}/decline`,
    {}
  )
  return result.kind === 'success'
    ? { kind: 'ok', request: result.data.request }
    : toFailure(result)
}

const toSent = (result: ApiResult<InviteSentResponse>): InviteSentResult => {
  if (result.kind !== 'success') return toFailure(result)
  const d = result.data
  if (
    !d ||
    typeof d.inviteLink !== 'string' ||
    typeof d.emailSent !== 'boolean' ||
    !d.request ||
    typeof d.request !== 'object'
  ) {
    return { kind: 'error', message: 'Invalid response' }
  }
  return {
    kind: 'sent',
    request: d.request,
    inviteLink: d.inviteLink,
    emailSent: d.emailSent,
  }
}

/** Create an invite for an email directly (POST /api/manage/invites). */
export async function createInvite(input: CreateAdminInvite): Promise<InviteSentResult> {
  const body: CreateAdminInvite = { email: input.email }
  if (input.name !== undefined) body.name = input.name
  return toSent(await apiPost<InviteSentResponse>('/api/manage/invites', body))
}

/** Send (or resend) an invite for a request. */
export const sendInvite = async (id: string): Promise<InviteSentResult> =>
  toSent(
    await apiPost<InviteSentResponse>(
      `/api/manage/invite-requests/${encodeURIComponent(id)}/invite`,
      {}
    )
  )

/** Decline a request. */
export const declineInvite = (id: string): Promise<InviteActionResult> => decline(id)

/** Send a test email to the signed-in admin (POST /api/manage/test-email). */
export async function sendTestEmail(): Promise<TestEmailResult> {
  const result = await apiPost<TestEmailResponse>('/api/manage/test-email', {})
  if (result.kind === 'success') {
    const d = result.data
    if (!d || typeof d.sentTo !== 'string' || typeof d.sender !== 'string') {
      return { kind: 'error', message: 'Invalid response' }
    }
    return { kind: 'sent', sentTo: d.sentTo, sender: d.sender }
  }
  if (result.kind === 'error') {
    if (result.status === 429 || result.code === 'RATE_LIMITED') {
      return { kind: 'rate-limited', retryAfterSeconds: TEST_EMAIL_COOLDOWN_SECONDS }
    }
    if (result.code === 'EMAIL_FAILED') return { kind: 'email-failed', message: result.error }
  }
  return toFailure(result)
}

const userPath = (userId: string) => `/api/manage/users/${encodeURIComponent(userId)}`
const userTripPath = (userId: string, tripId: string) =>
  `${userPath(userId)}/trips/${encodeURIComponent(tripId)}`

/** All users, including disabled and soft-deleted ones. */
export const listAdminUsers = () => apiGet<ListAdminUsersResponse>('/api/manage/users')

export const disableUser = (id: string) => apiPost<AdminUserSummary>(`${userPath(id)}/disable`, {})

export const enableUser = (id: string) => apiPost<AdminUserSummary>(`${userPath(id)}/enable`, {})

/** Soft delete; `confirmEmail` must match the user's email. */
export const deleteUser = (id: string, confirmEmail: string) => {
  const body: DeleteAdminUserRequest = { confirmEmail }
  // apiDelete takes no body, so go through apiRequest.
  return apiRequest<AdminUserSummary>('DELETE', userPath(id), body)
}

export const restoreUser = (id: string) => apiPost<AdminUserSummary>(`${userPath(id)}/restore`, {})

export const listInviteCodes = () =>
  apiGet<ListAdminInviteCodesResponse>('/api/manage/invite-codes')

export const revokeInviteCode = (handle: string) =>
  apiPost<{ ok: true }>(`/api/manage/invite-codes/${encodeURIComponent(handle)}/revoke`, {})

export const getSystemStatus = () => apiGet<AdminSystemStatus>('/api/manage/status')

/** Audit log, newest first; `before` is the opaque cursor returned by the previous page. */
export const listAuditEntries = ({ userId, before, limit }: Partial<ListAdminAuditQuery> = {}) => {
  const params = new URLSearchParams()
  if (userId) params.set('userId', userId)
  if (before) params.set('before', before)
  if (limit !== undefined) params.set('limit', String(limit))
  const query = params.toString()
  return apiGet<ListAdminAuditResponse>(`/api/manage/audit${query ? `?${query}` : ''}`)
}

export const getUserTrips = (userId: string) =>
  apiGet<AdminUserTripsResponse>(`${userPath(userId)}/trips`)

export const getUserTrip = (userId: string, tripId: string) =>
  apiGet<VersionedTrip>(userTripPath(userId, tripId))

/** Soft delete; `confirmName` must match the trip name. */
export const deleteUserTrip = (userId: string, tripId: string, confirmName: string) => {
  const body: DeleteAdminTripRequest = { confirmName }
  return apiRequest<DeleteTripResponse>('DELETE', userTripPath(userId, tripId), body)
}

export const restoreUserTrip = (userId: string, tripId: string) =>
  apiPost<{ ok: true }>(`${userTripPath(userId, tripId)}/restore`, {})
