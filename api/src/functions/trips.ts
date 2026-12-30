// Per-trip API (one row per trip, JSON in `data`, integer `version`).
// user_id comes ONLY from the validated session.
//   GET    /api/trips              all of the caller's trips + current trip id
//   PUT    /api/trips/{tripId}     create (baseVersion null) or overwrite (optimistic concurrency)
//   DELETE /api/trips/{tripId}     idempotent delete
//   POST   /api/trips/import       bulk insert-if-absent
//   PUT    /api/trip-selection     set the current trip
// dbo.trips (legacy blob) is never read or written here.
import { app } from '@azure/functions'
import type { HttpRequest, HttpResponseInit } from '@azure/functions'
import { MAX_ID_LENGTH, MAX_IMPORT_TRIPS } from '../contract/constants'
import { formatZodError } from '../contract/errors'
import {
  ImportTripsRequestSchema,
  PutTripRequestSchema,
  PutTripSelectionRequestSchema,
} from '../contract/trip'
import { addMissingTrips, chooseCurrentTrip, listTrips, removeTrip, saveTrip } from '../core/trips'
import { csrfGuard, error, fromException, json } from '../shared/http'
import { validateSession } from '../shared/session'
import { tripsRepository } from '../shared/tripsRepository'
import type {
  DeleteTripResponse,
  GetTripsResponse,
  ImportTripsResponse,
  PutTripResponse,
  PutTripSelectionResponse,
  TripConflictResponse,
} from '../shared/types'

export { MAX_ID_LENGTH, MAX_IMPORT_TRIPS }
/** SWA request ceiling is 30 MB. */
export const MAX_BODY_BYTES = 30 * 1024 * 1024

type ReadBody = { ok: true; body: unknown } | { ok: false; res: HttpResponseInit }

async function readBody(req: HttpRequest): Promise<ReadBody> {
  const declared = Number(req.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return { ok: false, res: error(413, 'Payload too large', 'PAYLOAD_TOO_LARGE') }
  }
  let text: string
  try {
    text = await req.text()
  } catch {
    return { ok: false, res: error(400, 'Invalid request body', 'INVALID_BODY') }
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    return { ok: false, res: error(413, 'Payload too large', 'PAYLOAD_TOO_LARGE') }
  }
  try {
    return { ok: true, body: JSON.parse(text) }
  } catch {
    return { ok: false, res: error(400, 'Invalid request body', 'INVALID_BODY') }
  }
}

const validPathId = (id: string | undefined): id is string =>
  id !== undefined && id.length >= 1 && id.length <= MAX_ID_LENGTH

export async function getTrips(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const user = await validateSession(req)
    if (!user) return error(401, 'Unauthorized')
    return json<GetTripsResponse>(await listTrips(tripsRepository, user.id))
  } catch (err) {
    return fromException(err)
  }
}

export async function putTrip(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const blocked = csrfGuard(req)
    if (blocked) return blocked
    const user = await validateSession(req)
    if (!user) return error(401, 'Unauthorized')
    const tripId = req.params?.tripId
    if (!validPathId(tripId)) return error(400, 'Invalid trip id')
    const read = await readBody(req)
    if (!read.ok) return read.res
    const parsed = PutTripRequestSchema.safeParse(read.body)
    if (!parsed.success) return error(400, formatZodError(parsed.error), 'INVALID_BODY')
    const { trip, baseVersion } = parsed.data
    if (trip.id !== tripId) return error(400, 'Invalid trip payload', 'INVALID_BODY')
    const result = await saveTrip(tripsRepository, user.id, trip, baseVersion)
    if (result.kind === 'saved') return json<PutTripResponse>({ version: result.version })
    const body: TripConflictResponse = { error: 'Version conflict', code: 'VERSION_CONFLICT', current: result.current }
    return { status: 409, jsonBody: body }
  } catch (err) {
    return fromException(err)
  }
}

export async function deleteTrip(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const blocked = csrfGuard(req)
    if (blocked) return blocked
    const user = await validateSession(req)
    if (!user) return error(401, 'Unauthorized')
    const tripId = req.params?.tripId
    if (!validPathId(tripId)) return error(400, 'Invalid trip id')
    await removeTrip(tripsRepository, user.id, tripId)
    return json<DeleteTripResponse>({ ok: true })
  } catch (err) {
    return fromException(err)
  }
}

export async function importTrips(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const blocked = csrfGuard(req)
    if (blocked) return blocked
    const user = await validateSession(req)
    if (!user) return error(401, 'Unauthorized')
    const read = await readBody(req)
    if (!read.ok) return read.res
    const parsed = ImportTripsRequestSchema.safeParse(read.body)
    if (!parsed.success) return error(400, formatZodError(parsed.error), 'INVALID_BODY')
    return json<ImportTripsResponse>(await addMissingTrips(tripsRepository, user.id, parsed.data.trips))
  } catch (err) {
    return fromException(err)
  }
}

export async function putTripSelection(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const blocked = csrfGuard(req)
    if (blocked) return blocked
    const user = await validateSession(req)
    if (!user) return error(401, 'Unauthorized')
    const read = await readBody(req)
    if (!read.ok) return read.res
    const parsed = PutTripSelectionRequestSchema.safeParse(read.body)
    if (!parsed.success) return error(400, formatZodError(parsed.error), 'INVALID_BODY')
    await chooseCurrentTrip(tripsRepository, user.id, parsed.data.currentTripId)
    return json<PutTripSelectionResponse>({ ok: true })
  } catch (err) {
    return fromException(err)
  }
}

app.http('tripsGet', { route: 'trips', methods: ['GET'], authLevel: 'anonymous', handler: getTrips })
app.http('tripsImport', { route: 'trips/import', methods: ['POST'], authLevel: 'anonymous', handler: importTrips })
app.http('tripPut', { route: 'trips/{tripId}', methods: ['PUT'], authLevel: 'anonymous', handler: putTrip })
app.http('tripDelete', { route: 'trips/{tripId}', methods: ['DELETE'], authLevel: 'anonymous', handler: deleteTrip })
app.http('tripSelectionPut', { route: 'trip-selection', methods: ['PUT'], authLevel: 'anonymous', handler: putTripSelection })
