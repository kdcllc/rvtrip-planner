// Admin access to a user's trips.
//   GET    /api/manage/users/{userId}/trips                    live + soft-deleted trips
//   GET    /api/manage/users/{userId}/trips/{tripId}
//   PUT    /api/manage/users/{userId}/trips/{tripId}           same version check as the user route
//   DELETE /api/manage/users/{userId}/trips/{tripId}           soft delete, body { confirmName }
//   POST   /api/manage/users/{userId}/trips/{tripId}/restore
import { app } from '@azure/functions'
import type { HttpRequest, HttpResponseInit } from '@azure/functions'
import { AdminPutTripRequestSchema, DeleteAdminTripRequestSchema } from '../contract/admin'
import type { AdminUserTripsResponse } from '../contract/admin'
import type { DeleteTripResponse, PutTripResponse, TripConflictResponse, VersionedTrip } from '../contract/api'
import { MAX_ID_LENGTH } from '../contract/constants'
import { formatZodError } from '../contract/errors'
import { deleteUserTrip, editUserTrip, restoreUserTrip, viewUserTrip, viewUserTrips } from '../core/adminTrips'
import type { AdminTripFailure, AdminTripsDeps } from '../core/adminTrips'
import { MAX_BODY_BYTES } from '../core/trips'
import { requireAdmin } from '../shared/admin'
import { recordAdminAudit } from '../shared/adminAudit'
import { createAdminRepository } from '../shared/adminRepository'
import { csrfGuard, error, fromException, json } from '../shared/http'
import { tripsRepository } from '../shared/tripsRepository'
import type { ApiUser } from '../shared/types'

function depsFor(admin: ApiUser): AdminTripsDeps {
  const repo = createAdminRepository(admin)
  return {
    trips: tripsRepository,
    findUser: (id) => repo.getUser(id),
    audit: (action, target) => recordAdminAudit(repo, admin, action, target),
  }
}

function failure(result: AdminTripFailure): HttpResponseInit {
  if (result.code === 'CONFIRMATION_MISMATCH') return error(400, 'Confirmation does not match', result.code)
  if (result.code === 'UNREADABLE_TRIP') return error(422, 'This stored trip cannot be read', result.code)
  return error(404, result.missing === 'user' ? 'User not found' : 'Trip not found', result.code)
}

type Ids = { userId: string; tripId: string }
type Action = (deps: AdminTripsDeps, ids: Ids, req: HttpRequest) => Promise<HttpResponseInit>

function route(action: Action, { mutates = false, needsTripId = true } = {}) {
  return async (req: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const admin = await requireAdmin(req)
      if (!('id' in admin)) return admin
      const denied = mutates ? csrfGuard(req) : null
      if (denied) return denied
      const { userId = '', tripId = '' } = req.params
      if (needsTripId && (!tripId || tripId.length > MAX_ID_LENGTH)) return error(400, 'Invalid trip id')
      return await action(depsFor(admin), { userId, tripId }, req)
    } catch (err) {
      return fromException(err)
    }
  }
}

const readJson = (req: HttpRequest): Promise<unknown> => req.json().catch(() => undefined)

/** The user route's body limit, checked on the declared and on the actual size. */
async function readTripBody(req: HttpRequest): Promise<{ body: unknown } | { tooLarge: HttpResponseInit }> {
  const tooLarge = { tooLarge: error(413, 'Payload too large', 'PAYLOAD_TOO_LARGE') }
  if (Number(req.headers.get('content-length')) > MAX_BODY_BYTES) return tooLarge
  try {
    const text = await req.text()
    if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) return tooLarge
    return { body: JSON.parse(text) }
  } catch {
    return { body: undefined }
  }
}

export const adminListUserTrips = route(
  async (deps, { userId }) => {
    const result = await viewUserTrips(deps, userId)
    return result.ok ? json<AdminUserTripsResponse>(result.value) : failure(result)
  },
  { needsTripId: false },
)

export const adminGetUserTrip = route(async (deps, { userId, tripId }) => {
  const result = await viewUserTrip(deps, userId, tripId)
  return result.ok ? json<VersionedTrip>(result.value) : failure(result)
})

export const adminPutUserTrip = route(
  async (deps, { userId, tripId }, req) => {
    const read = await readTripBody(req)
    if ('tooLarge' in read) return read.tooLarge
    const parsed = AdminPutTripRequestSchema.safeParse(read.body)
    if (!parsed.success) return error(400, formatZodError(parsed.error), 'INVALID_BODY')
    const { trip, baseVersion } = parsed.data
    if (trip.id !== tripId) return error(400, 'Invalid trip payload', 'INVALID_BODY')
    const result = await editUserTrip(deps, userId, trip, baseVersion)
    if (!result.ok) return failure(result)
    const saved = result.value
    if (saved.kind === 'saved') return json<PutTripResponse>({ version: saved.version })
    const body: TripConflictResponse = { error: 'Version conflict', code: 'VERSION_CONFLICT', current: saved.current }
    return { status: 409, jsonBody: body }
  },
  { mutates: true },
)

export const adminDeleteUserTrip = route(
  async (deps, { userId, tripId }, req) => {
    const parsed = DeleteAdminTripRequestSchema.safeParse(await readJson(req))
    if (!parsed.success) return error(400, 'Invalid request body', 'INVALID_BODY')
    const result = await deleteUserTrip(deps, userId, tripId, parsed.data.confirmName)
    return result.ok ? json<DeleteTripResponse>({ ok: true }) : failure(result)
  },
  { mutates: true },
)

export const adminRestoreUserTrip = route(
  async (deps, { userId, tripId }) => {
    const result = await restoreUserTrip(deps, userId, tripId)
    return result.ok ? json({ ok: true }) : failure(result)
  },
  { mutates: true },
)

const anonymous = 'anonymous' as const
const TRIP = 'manage/users/{userId}/trips/{tripId}'
app.http('adminListUserTrips', {
  route: 'manage/users/{userId}/trips',
  methods: ['GET'],
  authLevel: anonymous,
  handler: adminListUserTrips,
})
app.http('adminGetUserTrip', { route: TRIP, methods: ['GET'], authLevel: anonymous, handler: adminGetUserTrip })
app.http('adminPutUserTrip', { route: TRIP, methods: ['PUT'], authLevel: anonymous, handler: adminPutUserTrip })
app.http('adminDeleteUserTrip', { route: TRIP, methods: ['DELETE'], authLevel: anonymous, handler: adminDeleteUserTrip })
app.http('adminRestoreUserTrip', {
  route: `${TRIP}/restore`,
  methods: ['POST'],
  authLevel: anonymous,
  handler: adminRestoreUserTrip,
})
