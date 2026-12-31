import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  validate: vi.fn(),
  query: vi.fn(),
  csrf: vi.fn(),
  registered: [] as Array<{ name: string; opts: Record<string, unknown> }>,
}))
vi.mock('mssql', () => ({ default: {} }))
vi.mock('@azure/functions', () => ({
  app: { http: (name: string, opts: Record<string, unknown>) => h.registered.push({ name, opts }) },
}))
vi.mock('../shared/session', () => ({ validateSession: h.validate }))
vi.mock('../shared/db', async () => {
  class DatabaseUnavailableError extends Error {}
  return {
    query: h.query,
    sql: { UniqueIdentifier: 'uid', NVarChar: () => 'nvarchar', MAX: 'max', Int: 'int' },
    DatabaseUnavailableError,
  }
})
vi.mock('../shared/http', async (importOriginal) => {
  const { DatabaseUnavailableError } = await import('../shared/db')
  return {
    ...(await importOriginal<typeof import('../shared/http')>()),
    csrfGuard: h.csrf,
    json: (b: unknown, status = 200) => ({ status, jsonBody: b }),
    error: (status: number, error: string, code?: string) => ({
      status,
      jsonBody: code ? { error, code } : { error },
    }),
    fromException: (e: unknown) =>
      e instanceof DatabaseUnavailableError ? { status: 503 } : { status: 500 },
  }
})

import { importTrips, putTrip, putTripSelection } from './trips'

const trip = { id: 't1', name: 'Trip', stops: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' }

function mk(body: unknown) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return { method: 'PUT', params: { tripId: 't1' }, headers: { get: () => null }, text: async () => text } as never
}

beforeEach(() => {
  h.query.mockReset()
  h.csrf.mockReturnValue(null)
  h.validate.mockResolvedValue({ id: 'u1', email: 'a@b.c' })
})

describe('trips request validation', () => {
  it.each([
    ['putTrip', putTrip, { trip: { ...trip, name: 5 }, baseVersion: null }, 'trip.name: '],
    ['importTrips', importTrips, { trips: [trip, { ...trip, id: '' }] }, 'trips.1.id: '],
    ['putTripSelection', putTripSelection, { currentTripId: 5 }, 'currentTripId: '],
  ])('%s returns 400 INVALID_BODY naming the failing path', async (_name, handler, body, prefix) => {
    const res = await handler(mk(body))
    expect(res.status).toBe(400)
    const json = res.jsonBody as { error: string; code: string }
    expect(json.code).toBe('INVALID_BODY')
    expect(json.error.startsWith(prefix)).toBe(true)
    expect(h.query).not.toHaveBeenCalled()
  })

  it.each([
    ['putTrip', putTrip],
    ['importTrips', importTrips],
    ['putTripSelection', putTripSelection],
  ])('%s returns 400 INVALID_BODY for invalid JSON', async (_name, handler) => {
    const res = await handler(mk('{nope'))
    expect(res).toEqual({ status: 400, jsonBody: { error: 'Invalid request body', code: 'INVALID_BODY' } })
    expect(h.query).not.toHaveBeenCalled()
  })

  it('returns 400 INVALID_BODY when reading the body throws', async () => {
    const req = {
      method: 'PUT',
      params: { tripId: 't1' },
      headers: { get: () => null },
      text: async () => {
        throw new Error('stream')
      },
    } as never
    expect(await putTrip(req)).toEqual({ status: 400, jsonBody: { error: 'Invalid request body', code: 'INVALID_BODY' } })
  })

  it('returns 400 INVALID_BODY when the path and body ids differ', async () => {
    const res = await putTrip(mk({ trip: { ...trip, id: 'other' }, baseVersion: null }))
    expect(res).toEqual({ status: 400, jsonBody: { error: 'Invalid trip payload', code: 'INVALID_BODY' } })
    expect(h.query).not.toHaveBeenCalled()
  })
})
