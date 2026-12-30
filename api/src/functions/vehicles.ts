// Vehicle garage API over dbo.vehicle_profiles (one row per user, JSON in `data`).
// user_id comes ONLY from the validated session.
//   GET /api/vehicles   the caller's garage, or { garage: null }
//   PUT /api/vehicles   validate and upsert the caller's garage
// Legacy rows hold a single VehicleProfile; GET reads them as a one-vehicle garage.
import { app } from '@azure/functions'
import type { HttpRequest, HttpResponseInit } from '@azure/functions'
import { query, sql } from '../shared/db'
import { csrfGuard, error, fromException, json } from '../shared/http'
import { validateSession } from '../shared/session'
import { formatZodError } from '../contract/errors'
import { PutVehiclesRequestSchema, VehicleGarageSchema, VehicleSchema } from '../contract/vehicle'
import { VEHICLES_BODY_MAX_BYTES } from '../shared/types'
import type { GetVehiclesResponse, PutVehiclesResponse, VehicleGarage } from '../shared/types'

/** Legacy rows hold a profile without an id. */
const LegacyProfileSchema = VehicleSchema.omit({ id: true })

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Reads a stored row: a garage, or a legacy single profile promoted to a one-vehicle garage. */
function parseRow(data: string, userId: string): VehicleGarage | null {
  try {
    const parsed: unknown = JSON.parse(data)
    if (isObject(parsed) && 'vehicles' in parsed) {
      const g = VehicleGarageSchema.safeParse(parsed)
      return g.success ? g.data : null
    }
    if (!isObject(parsed)) return null
    const p = LegacyProfileSchema.safeParse(parsed)
    if (!p.success) return null
    const id = userId.toLowerCase()
    return { vehicles: [{ ...p.data, id }], defaultVehicleId: id }
  } catch {
    return null
  }
}

export async function getVehicles(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const user = await validateSession(req)
    if (!user) return error(401, 'Unauthorized')
    const rows = await query<{ data: string }>('SELECT data FROM dbo.vehicle_profiles WHERE user_id = @userId', {
      userId: { type: sql.UniqueIdentifier, value: user.id },
    })
    const row = rows.recordset[0]
    return json<GetVehiclesResponse>({ garage: row ? parseRow(row.data, user.id) : null })
  } catch (err) {
    return fromException(err)
  }
}

export async function putVehicles(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const denied = csrfGuard(req)
    if (denied) return denied
    const user = await validateSession(req)
    if (!user) return error(401, 'Unauthorized')
    const tooLarge = () => error(413, 'Payload too large', 'PAYLOAD_TOO_LARGE')
    const declared = Number(req.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > VEHICLES_BODY_MAX_BYTES) return tooLarge()
    let text: string
    try {
      text = await req.text()
    } catch {
      return error(400, 'Invalid request body', 'INVALID_BODY')
    }
    if (Buffer.byteLength(text, 'utf8') > VEHICLES_BODY_MAX_BYTES) return tooLarge()
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      return error(400, 'Invalid request body', 'INVALID_BODY')
    }
    const result = PutVehiclesRequestSchema.safeParse(body)
    if (!result.success) return error(400, formatZodError(result.error), 'INVALID_BODY')
    const { garage } = result.data
    await query(
      `MERGE dbo.vehicle_profiles AS t
USING (SELECT @userId AS user_id) AS s ON t.user_id = s.user_id
WHEN MATCHED THEN UPDATE SET data = @data, updated_at = SYSUTCDATETIME()
WHEN NOT MATCHED THEN INSERT (user_id, data, updated_at) VALUES (@userId, @data, SYSUTCDATETIME());`,
      {
        userId: { type: sql.UniqueIdentifier, value: user.id },
        data: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(garage) },
      },
    )
    return json<PutVehiclesResponse>({ garage })
  } catch (err) {
    return fromException(err)
  }
}

app.http('getVehicles', { route: 'vehicles', methods: ['GET'], authLevel: 'anonymous', handler: getVehicles })
app.http('putVehicles', { route: 'vehicles', methods: ['PUT'], authLevel: 'anonymous', handler: putVehicles })
