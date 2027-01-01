import { describe, expect, it } from 'vitest'
import { MAX_IMPORT_TRIPS } from './constants'
import { formatZodError } from './errors'
import {
  ImportTripsRequestSchema,
  PutTripRequestSchema,
  StoredTripSchema,
  TripInputSchema,
  TripStopSchema,
} from './trip'

const stop = { id: 's1', label: 'A', address: 'x', startDate: '', endDate: '' }
const trip = { id: 't1', name: 'Trip', stops: [stop], createdAt: '2026-01-01', updatedAt: '2026-01-01' }

const messageOf = (result: ReturnType<typeof TripInputSchema.safeParse>) =>
  result.success ? null : formatZodError(result.error)

describe('TripStopSchema durationFromPreviousSeconds', () => {
  it('accepts a stop with and without the field', () => {
    const timed = { ...stop, durationFromPreviousSeconds: 9600 }
    expect(TripStopSchema.parse(timed)).toEqual(timed)
    expect(TripStopSchema.parse(stop)).toEqual(stop)
  })

  it.each([[-1], ['9600']])('rejects %s', (durationFromPreviousSeconds) => {
    const result = TripStopSchema.safeParse({ ...stop, durationFromPreviousSeconds })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(['durationFromPreviousSeconds'])
  })
})

describe('TripInputSchema', () => {
  it('accepts a full valid trip unchanged', () => {
    const full = {
      ...trip,
      vehicleId: 'v1',
      vehicleSettings: { mpg: 9 },
      stops: [{ ...stop, location: { lat: 1, lng: 2 }, reservationStatus: 'reserved', nightlyCost: 40 }],
    }
    expect(TripInputSchema.parse(full)).toEqual(full)
  })

  it('strips an unknown top-level key', () => {
    expect(TripInputSchema.parse({ ...trip, extra: 1 })).toEqual(trip)
  })

  it('keeps unknown stop fields', () => {
    const parsed = TripInputSchema.parse({ ...trip, stops: [{ ...stop, legacy: 'keep' }] })
    expect(parsed.stops[0]).toEqual({ ...stop, legacy: 'keep' })
  })

  it.each([['bad id!'], [42], ['a'.repeat(65)]])('drops the invalid vehicleId %s without failing', (vehicleId) => {
    expect(TripInputSchema.parse({ ...trip, vehicleId })).toEqual(trip)
  })

  it('rejects a missing name', () => {
    const rest = { ...trip, name: undefined }
    expect(messageOf(TripInputSchema.safeParse(rest))).toMatch(/^name: /)
  })

  it('rejects stops that are not an array', () => {
    expect(messageOf(TripInputSchema.safeParse({ ...trip, stops: {} }))).toMatch(/^stops: /)
  })

  it('rejects a stop without a label', () => {
    const noLabel = { ...stop, label: undefined }
    expect(messageOf(TripInputSchema.safeParse({ ...trip, stops: [stop, noLabel] }))).toBe(
      'stops.1: each stop must have a string id and label',
    )
  })
})

describe('request schemas', () => {
  it('accepts a null or positive integer baseVersion', () => {
    expect(PutTripRequestSchema.parse({ trip, baseVersion: null }).baseVersion).toBeNull()
    expect(PutTripRequestSchema.parse({ trip, baseVersion: 1 }).baseVersion).toBe(1)
  })

  it.each([[1.5], [0]])('rejects baseVersion %s', (baseVersion) => {
    const result = PutTripRequestSchema.safeParse({ trip, baseVersion })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(['baseVersion'])
  })

  it('accepts MAX_IMPORT_TRIPS trips and rejects one more', () => {
    const trips = Array.from({ length: MAX_IMPORT_TRIPS }, (_, i) => ({ ...trip, id: `t${i}` }))
    expect(ImportTripsRequestSchema.parse({ trips }).trips).toHaveLength(200)
    const result = ImportTripsRequestSchema.safeParse({ trips: [...trips, trip] })
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.path).toEqual(['trips'])
  })
})

describe('StoredTripSchema', () => {
  it('returns the stored object with unknown keys and an invalid vehicleId unchanged', () => {
    const stored = { ...trip, extra: { a: 1 }, vehicleId: 'bad id!' }
    const parsed = StoredTripSchema.parse(stored)
    expect(parsed).toBe(stored)
    expect(parsed).toEqual({ ...trip, extra: { a: 1 }, vehicleId: 'bad id!' })
  })

  it('rejects a row without a name', () => {
    expect(StoredTripSchema.safeParse({ ...trip, name: undefined }).success).toBe(false)
  })
})

describe('formatZodError', () => {
  it('returns <path>: <message> for a nested issue', () => {
    const result = PutTripRequestSchema.safeParse({ trip, baseVersion: 1.5 })
    expect(result.success).toBe(false)
    if (!result.success) expect(formatZodError(result.error)).toBe('baseVersion: baseVersion must be an integer')
  })

  it('returns the bare message for an empty path', () => {
    const result = StoredTripSchema.safeParse(null)
    expect(result.success).toBe(false)
    if (!result.success) expect(formatZodError(result.error)).toBe('invalid trip')
  })
})
