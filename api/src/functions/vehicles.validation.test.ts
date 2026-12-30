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
    sql: { UniqueIdentifier: 'uid', NVarChar: () => 'nvarchar', MAX: 'max' },
    DatabaseUnavailableError,
  }
})
vi.mock('../shared/http', async () => {
  const { DatabaseUnavailableError } = await import('../shared/db')
  return {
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

import { putVehicles } from './vehicles'

const v1 = { id: 'v1', name: 'Rig', fuelType: 'diesel', mpg: 9.5, tankGallons: 80 }

function put(body: unknown) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return putVehicles({ method: 'PUT', headers: { get: () => null }, text: async () => text } as never)
}

beforeEach(() => {
  h.query.mockReset()
  h.csrf.mockReturnValue(null)
  h.validate.mockResolvedValue({ id: 'u1', email: 'a@b.c' })
})

describe('vehicles request validation', () => {
  it.each([
    [
      'a bad vehicle field',
      { garage: { vehicles: [{ ...v1, mpg: 1 }], defaultVehicleId: 'v1' } },
      'garage.vehicles.0.mpg: mpg must be a number between 5 and 100',
    ],
    ['a missing garage', {}, 'garage: garage must be an object'],
    ['a non-object body', [], 'garage must be an object'],
  ])('returns 400 INVALID_BODY for %s', async (_name, body, message) => {
    expect(await put(body)).toEqual({ status: 400, jsonBody: { error: message, code: 'INVALID_BODY' } })
    expect(h.query).not.toHaveBeenCalled()
  })

  it('returns 400 INVALID_BODY for invalid JSON', async () => {
    expect(await put('{nope')).toEqual({
      status: 400,
      jsonBody: { error: 'Invalid request body', code: 'INVALID_BODY' },
    })
    expect(h.query).not.toHaveBeenCalled()
  })
})
