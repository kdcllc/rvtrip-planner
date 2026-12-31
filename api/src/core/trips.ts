// Trip rules, free of Azure, SQL and HTTP. Storage is reached through the TripsRepository port.
import type { VersionedTrip } from '../contract/api'
import { StoredTripSchema } from '../contract/trip'
import type { Trip } from '../contract/trip'

/** Largest accepted trip request body (the SWA request ceiling is 30 MB). */
export const MAX_BODY_BYTES = 30 * 1024 * 1024

export type StoredTripRow = { data: string; version: number }

export type DeletedTripRow = { tripId: string; name: string; deletedAt: string }

/** An admin change to record: the row is written with the change, and only if a trip row changed. */
export type TripAudit = { adminUserId: string; adminEmail: string; action: 'delete_trip' | 'restore_trip' }

/** Every method is scoped to the given user. Reads never return soft-deleted trips. */
export interface TripsRepository {
  /** Most recently changed first. */
  listRows(userId: string): Promise<(StoredTripRow & { tripId: string })[]>
  findRow(userId: string, tripId: string): Promise<StoredTripRow | null>
  currentTripId(userId: string): Promise<string | null>
  /** False when the trip id already exists. A soft-deleted row of that id is replaced. */
  create(userId: string, tripId: string, data: string): Promise<boolean>
  /** The new version, or null when no live row has `baseVersion`. */
  replace(userId: string, tripId: string, data: string, baseVersion: number): Promise<number | null>
  /** False when the trip id already exists, including a lost race. */
  createIfAbsent(userId: string, tripId: string, data: string): Promise<boolean>
  setCurrentTripId(userId: string, tripId: string | null): Promise<void>
  /** Soft delete: hides the trip (restorable until purged) and clears a selection of it; false when no live row. */
  softRemove(userId: string, tripId: string, audit?: TripAudit): Promise<boolean>
  /** False when no soft-deleted row. */
  restore(userId: string, tripId: string, audit?: TripAudit): Promise<boolean>
  listDeleted(userId: string): Promise<DeletedTripRow[]>
}

export type PutResult = { kind: 'saved'; version: number } | { kind: 'conflict'; current: VersionedTrip | null }

/** Null for a row that is not valid JSON or not a trip. */
export function parseRow({ data, version }: StoredTripRow): VersionedTrip | null {
  try {
    const parsed = StoredTripSchema.safeParse(JSON.parse(data))
    return parsed.success ? { trip: parsed.data, version } : null
  } catch {
    return null
  }
}

/** A stored trip that cannot be parsed; `name` is null when none can be read from it. */
export type UnreadableTrip = { id: string; name: string | null }

function storedName(data: string): string | null {
  try {
    const name = (JSON.parse(data) as { name?: unknown } | null)?.name
    return typeof name === 'string' && name.trim() ? name : null
  } catch {
    return null
  }
}

export async function listAllTrips(
  repo: TripsRepository,
  userId: string,
): Promise<{ trips: VersionedTrip[]; currentTripId: string | null; unreadable: UnreadableTrip[] }> {
  const trips: VersionedTrip[] = []
  const unreadable: UnreadableTrip[] = []
  for (const row of await repo.listRows(userId)) {
    const parsed = parseRow(row)
    if (parsed) trips.push(parsed)
    else unreadable.push({ id: row.tripId, name: storedName(row.data) })
  }
  const id = await repo.currentTripId(userId)
  const currentTripId = id !== null && trips.some((t) => t.trip.id === id) ? id : null
  return { trips, currentTripId, unreadable }
}

/** Unreadable rows are left out. */
export async function listTrips(
  repo: TripsRepository,
  userId: string,
): Promise<{ trips: VersionedTrip[]; currentTripId: string | null }> {
  const { trips, currentTripId } = await listAllTrips(repo, userId)
  return { trips, currentTripId }
}

export async function conflict(repo: TripsRepository, userId: string, tripId: string): Promise<PutResult> {
  const row = await repo.findRow(userId, tripId)
  return { kind: 'conflict', current: row ? parseRow(row) : null }
}

/** `baseVersion` null creates the trip; otherwise the stored version must match. */
export async function saveTrip(
  repo: TripsRepository,
  userId: string,
  trip: Trip,
  baseVersion: number | null,
): Promise<PutResult> {
  const data = JSON.stringify(trip)
  if (baseVersion === null) {
    if (!(await repo.create(userId, trip.id, data))) return conflict(repo, userId, trip.id)
    return { kind: 'saved', version: 1 }
  }
  const version = await repo.replace(userId, trip.id, data, baseVersion)
  if (version === null) return conflict(repo, userId, trip.id)
  return { kind: 'saved', version }
}

/** Soft delete, idempotent. Saving the same id again as a new trip revives it. */
export async function removeTrip(repo: TripsRepository, userId: string, tripId: string): Promise<void> {
  await repo.softRemove(userId, tripId)
}

/** Stores the trips that do not exist yet; repeats within the request are skipped. */
export async function addMissingTrips(
  repo: TripsRepository,
  userId: string,
  trips: Trip[],
): Promise<{ imported: string[]; skipped: string[] }> {
  const imported: string[] = []
  const skipped: string[] = []
  const seen = new Set<string>()
  for (const trip of trips) {
    if (seen.has(trip.id)) {
      skipped.push(trip.id)
      continue
    }
    seen.add(trip.id)
    if (await repo.createIfAbsent(userId, trip.id, JSON.stringify(trip))) imported.push(trip.id)
    else skipped.push(trip.id)
  }
  return { imported, skipped }
}

export function chooseCurrentTrip(repo: TripsRepository, userId: string, tripId: string | null): Promise<void> {
  return repo.setCurrentTripId(userId, tripId)
}
