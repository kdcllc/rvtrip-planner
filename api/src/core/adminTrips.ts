// Admin access to any user's trips. Pure: the trip storage, the user lookup and the audit writer
// are injected. Accounts are protected, trips are not: any existing user's trips may be acted on.
import type { AdminAuditAction, AdminUserTripsResponse } from '../contract/admin'
import type { VersionedTrip } from '../contract/api'
import type { Trip } from '../contract/trip'
import { listTrips, saveTrip } from './trips'
import type { PutResult, TripsRepository } from './trips'

export type AdminTripsDeps = {
  trips: TripsRepository
  /** Includes disabled and soft-deleted users; null once unknown or purged. */
  findUser(id: string): Promise<{ id: string; email: string } | null>
  /** Must reject for a mutating action whose audit row cannot be written. */
  audit(action: AdminAuditAction, target: { userId: string; tripId?: string; detail?: string }): Promise<void>
}

export type AdminTripFailure =
  | { ok: false; status: 404; code: 'NOT_FOUND'; missing: 'user' | 'trip' }
  | { ok: false; status: 400; code: 'CONFIRMATION_MISMATCH' }
export type AdminTripResult<T> = { ok: true; value: T } | AdminTripFailure

const NO_USER: AdminTripFailure = { ok: false, status: 404, code: 'NOT_FOUND', missing: 'user' }
const NO_TRIP: AdminTripFailure = { ok: false, status: 404, code: 'NOT_FOUND', missing: 'trip' }
const MISMATCH: AdminTripFailure = { ok: false, status: 400, code: 'CONFIRMATION_MISMATCH' }
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const done = <T>(value: T): AdminTripResult<T> => ({ ok: true, value })

async function findOwner(deps: AdminTripsDeps, userId: string) {
  return GUID.test(userId) ? deps.findUser(userId) : null
}

async function findTrip(deps: AdminTripsDeps, userId: string, tripId: string): Promise<VersionedTrip | null> {
  const { trips } = await listTrips(deps.trips, userId)
  return trips.find((t) => t.trip.id === tripId) ?? null
}

export async function viewUserTrips(
  deps: AdminTripsDeps,
  userId: string,
): Promise<AdminTripResult<AdminUserTripsResponse>> {
  const owner = await findOwner(deps, userId)
  if (!owner) return NO_USER
  const live = await listTrips(deps.trips, userId)
  const deleted = await deps.trips.listDeleted(userId)
  await deps.audit('view_trips', { userId })
  return done({
    ...live,
    owner: { id: owner.id, email: owner.email },
    deletedTrips: deleted.map(({ tripId, name, deletedAt }) => ({ id: tripId, name, deletedAt })),
  })
}

export async function viewUserTrip(
  deps: AdminTripsDeps,
  userId: string,
  tripId: string,
): Promise<AdminTripResult<VersionedTrip>> {
  if (!(await findOwner(deps, userId))) return NO_USER
  const found = await findTrip(deps, userId, tripId)
  if (!found) return NO_TRIP
  await deps.audit('view_trip', { userId, tripId })
  return done(found)
}

/** Audit first, so an unaudited change is never applied. The owner's selection is left alone. */
export async function editUserTrip(
  deps: AdminTripsDeps,
  userId: string,
  trip: Trip,
  baseVersion: number | null,
): Promise<AdminTripResult<PutResult>> {
  if (!(await findOwner(deps, userId))) return NO_USER
  const detail = `version ${(baseVersion ?? 0) + 1}`
  await deps.audit('edit_trip', { userId, tripId: trip.id, detail })
  return done(await saveTrip(deps.trips, userId, trip, baseVersion))
}

/** `softRemove` also clears the owner's selection when it pointed at this trip. */
export async function deleteUserTrip(
  deps: AdminTripsDeps,
  userId: string,
  tripId: string,
  confirmName: string,
): Promise<AdminTripResult<null>> {
  if (!(await findOwner(deps, userId))) return NO_USER
  const found = await findTrip(deps, userId, tripId)
  if (!found) return NO_TRIP
  if (confirmName.trim() !== found.trip.name.trim()) return MISMATCH
  await deps.audit('delete_trip', { userId, tripId })
  return (await deps.trips.softRemove(userId, tripId)) ? done(null) : NO_TRIP
}

export async function restoreUserTrip(
  deps: AdminTripsDeps,
  userId: string,
  tripId: string,
): Promise<AdminTripResult<null>> {
  if (!(await findOwner(deps, userId))) return NO_USER
  const deleted = await deps.trips.listDeleted(userId)
  if (!deleted.some((t) => t.tripId === tripId)) return NO_TRIP
  await deps.audit('restore_trip', { userId, tripId })
  return (await deps.trips.restore(userId, tripId)) ? done(null) : NO_TRIP
}
