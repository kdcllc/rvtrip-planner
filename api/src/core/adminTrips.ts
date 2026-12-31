// Admin access to any user's trips. Pure: the trip storage, the user lookup and the audit writer
// are injected. Accounts are protected, trips are not: any existing user's trips may be acted on.
import type { AdminAuditAction, AdminUserTripsResponse } from '../contract/admin'
import type { VersionedTrip } from '../contract/api'
import type { Trip } from '../contract/trip'
import { conflict, listAllTrips, saveTrip } from './trips'
import type { PutResult, TripAudit, TripsRepository, UnreadableTrip } from './trips'

export type AdminTripsDeps = {
  trips: TripsRepository
  /** The acting admin. */
  admin: { id: string; email: string }
  /** Includes disabled and soft-deleted users; null once unknown or purged. */
  findUser(id: string): Promise<{ id: string; email: string } | null>
  /**
   * Must reject for a mutating action whose audit row cannot be written. Delete and restore are
   * audited by the repository, in the transaction of the change.
   */
  audit(action: AdminAuditAction, target: { userId: string; tripId?: string; detail?: string }): Promise<void>
}

export type AdminTripFailure =
  | { ok: false; status: 404; code: 'NOT_FOUND'; missing: 'user' | 'trip' }
  | { ok: false; status: 400; code: 'CONFIRMATION_MISMATCH' }
  | { ok: false; status: 422; code: 'UNREADABLE_TRIP' }
export type AdminTripResult<T> = { ok: true; value: T } | AdminTripFailure

const NO_USER: AdminTripFailure = { ok: false, status: 404, code: 'NOT_FOUND', missing: 'user' }
const NO_TRIP: AdminTripFailure = { ok: false, status: 404, code: 'NOT_FOUND', missing: 'trip' }
const MISMATCH: AdminTripFailure = { ok: false, status: 400, code: 'CONFIRMATION_MISMATCH' }
const UNREADABLE: AdminTripFailure = { ok: false, status: 422, code: 'UNREADABLE_TRIP' }
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const tripAudit = ({ admin }: AdminTripsDeps, action: TripAudit['action']): TripAudit => ({
  adminUserId: admin.id,
  adminEmail: admin.email,
  action,
})

const done = <T>(value: T): AdminTripResult<T> => ({ ok: true, value })

async function findOwner(deps: AdminTripsDeps, userId: string) {
  return GUID.test(userId) ? deps.findUser(userId) : null
}

type FoundTrip = { readable: VersionedTrip } | { unreadable: UnreadableTrip }

async function findTrip(deps: AdminTripsDeps, userId: string, tripId: string): Promise<FoundTrip | null> {
  const { trips, unreadable } = await listAllTrips(deps.trips, userId)
  const readable = trips.find((t) => t.trip.id === tripId)
  if (readable) return { readable }
  const broken = unreadable.find((t) => t.id === tripId)
  return broken ? { unreadable: broken } : null
}

export async function viewUserTrips(
  deps: AdminTripsDeps,
  userId: string,
): Promise<AdminTripResult<AdminUserTripsResponse>> {
  const owner = await findOwner(deps, userId)
  if (!owner) return NO_USER
  const { unreadable, ...live } = await listAllTrips(deps.trips, userId)
  const deleted = await deps.trips.listDeleted(userId)
  await deps.audit('view_trips', { userId })
  return done({
    ...live,
    owner: { id: owner.id, email: owner.email },
    deletedTrips: deleted.map(({ tripId, name, deletedAt }) => ({ id: tripId, name, deletedAt })),
    unreadableTrips: unreadable,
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
  if (!('readable' in found)) return UNREADABLE
  await deps.audit('view_trip', { userId, tripId })
  return done(found.readable)
}

/**
 * A stale save writes no audit row. Otherwise audit first, so an unaudited change is never applied
 * (a save that loses a race after the check still leaves its row). The owner's selection is left alone.
 */
export async function editUserTrip(
  deps: AdminTripsDeps,
  userId: string,
  trip: Trip,
  baseVersion: number | null,
): Promise<AdminTripResult<PutResult>> {
  if (!(await findOwner(deps, userId))) return NO_USER
  const current = await deps.trips.findRow(userId, trip.id)
  const stale = baseVersion === null ? Boolean(current) : current?.version !== baseVersion
  if (stale) return done(await conflict(deps.trips, userId, trip.id))
  const detail = `attempted, version ${(baseVersion ?? 0) + 1}`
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
  // An unreadable trip with no readable name is confirmed by its id.
  const expected = 'readable' in found ? found.readable.trip.name : (found.unreadable.name ?? tripId)
  if (confirmName.trim() !== expected.trim()) return MISMATCH
  const removed = await deps.trips.softRemove(userId, tripId, tripAudit(deps, 'delete_trip'))
  return removed ? done(null) : NO_TRIP
}

export async function restoreUserTrip(
  deps: AdminTripsDeps,
  userId: string,
  tripId: string,
): Promise<AdminTripResult<null>> {
  if (!(await findOwner(deps, userId))) return NO_USER
  const deleted = await deps.trips.listDeleted(userId)
  if (!deleted.some((t) => t.tripId === tripId)) return NO_TRIP
  const restored = await deps.trips.restore(userId, tripId, tripAudit(deps, 'restore_trip'))
  return restored ? done(null) : NO_TRIP
}
