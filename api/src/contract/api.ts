// Wire types of the HTTP API. Trip and vehicle shapes come from their schemas.
import type { Trip } from './trip'
import type { VehicleGarage } from './vehicle'

// ---- Common ----
export type ApiUser = {
  id: string
  email: string
  isAdmin: boolean
}

/** Body of every error response. Never contains stack traces, SQL or connection details. */
export type ApiError = {
  error: string
  code?: string
}

/** `code` values of the admin console's error responses. */
export type AdminErrorCode = 'PROTECTED_ACCOUNT' | 'CONFIRMATION_MISMATCH' | 'NOT_FOUND' | 'INVITE_ALREADY_USED' | 'UNREADABLE_TRIP'

// ---- GET /api/ping ----
export type PingResponse = { ok: true }

// ---- POST /api/register ----
export type RegisterRequest = {
  email: string
  password: string
  inviteCode: string
}
export type RegisterResponse = { user: ApiUser }

// ---- POST /api/login ----
export type LoginRequest = {
  email: string
  password: string
}
export type LoginResponse = { user: ApiUser }

// ---- POST /api/logout ----
export type LogoutResponse = { ok: true }

// ---- GET /api/me ----
export type MeResponse = { user: ApiUser }

// ---- POST /api/forgot-password ----
export type ForgotPasswordRequest = { email: string }
/** Always returned with 200 to avoid account enumeration. */
export type ForgotPasswordResponse = { ok: true }

// ---- POST /api/reset-password ----
export type ResetPasswordRequest = {
  token: string
  password: string
}
export type ResetPasswordResponse = { ok: true }

// ---- Per-trip persistence ----
export type VersionedTrip = { trip: Trip; version: number }

// GET /api/trips
export type GetTripsResponse = { trips: VersionedTrip[]; currentTripId: string | null }

// PUT /api/trips/{id} (baseVersion null = create)
export type PutTripRequest = { trip: Trip; baseVersion: number | null }
export type PutTripResponse = { version: number }
export type TripConflictResponse = ApiError & {
  code: 'VERSION_CONFLICT'
  current: VersionedTrip | null
}

// DELETE /api/trips/{id}
export type DeleteTripResponse = { ok: true }

// POST /api/trips/import
export type ImportTripsRequest = { trips: Trip[] }
export type ImportTripsResponse = { imported: string[]; skipped: string[] }

// PUT /api/trips/selection
export type PutTripSelectionRequest = { currentTripId: string | null }
export type PutTripSelectionResponse = { ok: true }

// ---- Invite requests ----
export type InviteRequestStatus = 'pending' | 'invited' | 'declined' | 'registered'

// POST /api/invite-requests (`website` is a honeypot field)
export type CreateInviteRequest = {
  email: string
  name: string
  note?: string
  website?: string
}
export type CreateInviteResponse = { ok: true }

export type AdminInviteRequest = {
  id: string
  email: string
  name: string
  note: string | null
  status: InviteRequestStatus
  createdAt: string
  invitedAt: string | null
  inviteCount: number
}
export type ListInviteRequestsResponse = { requests: AdminInviteRequest[] }
export type InviteActionResponse = { request: AdminInviteRequest }
// POST /api/manage/invites (admin only). Blank/missing name defaults server-side to the email local part.
export type CreateAdminInvite = { email: string; name?: string }
// Returned by POST /api/manage/invites and POST /api/manage/invite-requests/{id}/invite.
// inviteLink carries the plain one-time code: shown to the admin once, never stored or logged.
// emailSent=false means the email failed or is not configured; the code stays valid.
export type InviteSentResponse = { request: AdminInviteRequest; inviteLink: string; emailSent: boolean }
/** Response of POST /api/manage/test-email. */
export type TestEmailResponse = { sentTo: string; sender: string }

// ---- Vehicle profile and fuel price history ----
// GET /api/vehicles
export type GetVehiclesResponse = { garage: VehicleGarage | null }
// PUT /api/vehicles
export type PutVehiclesRequest = { garage: VehicleGarage }
export type PutVehiclesResponse = { garage: VehicleGarage }
/** One weekly price: week is YYYY-MM-DD, price is USD per gallon. */
export type FuelPricePoint = { week: string; price: number }
// GET /api/fuel-prices
export type GetFuelPricesResponse = {
  area: string
  product: string
  configured: boolean
  points: FuelPricePoint[]
  latest: FuelPricePoint | null
}

// ---- GET /api/campgrounds ----
export type { CampgroundSearchQuery, CampgroundSearchResponse } from './campground'
