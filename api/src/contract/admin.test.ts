import { describe, expect, it } from 'vitest'
import {
  AdminPutTripRequestSchema,
  DeleteAdminTripRequestSchema,
  DeleteAdminUserRequestSchema,
  ListAdminAuditQuerySchema,
} from './admin'
import { PutTripRequestSchema } from './trip'

const trip = { id: 't1', name: 'Trip', stops: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' }

describe('delete confirmations', () => {
  it('parses a string confirmation and rejects a missing or non-string one', () => {
    expect(DeleteAdminUserRequestSchema.parse({ confirmEmail: 'a@b.c' })).toEqual({ confirmEmail: 'a@b.c' })
    expect(DeleteAdminUserRequestSchema.safeParse({}).success).toBe(false)
    expect(DeleteAdminUserRequestSchema.safeParse({ confirmEmail: 1 }).success).toBe(false)
    expect(DeleteAdminTripRequestSchema.parse({ confirmName: 'Trip' })).toEqual({ confirmName: 'Trip' })
    expect(DeleteAdminTripRequestSchema.safeParse({}).success).toBe(false)
    expect(DeleteAdminTripRequestSchema.safeParse({ confirmName: null }).success).toBe(false)
  })
})

describe('AdminPutTripRequestSchema', () => {
  it('is the user put schema', () => {
    expect(AdminPutTripRequestSchema).toBe(PutTripRequestSchema)
    expect(AdminPutTripRequestSchema.safeParse({ trip, baseVersion: 2 }).success).toBe(true)
    expect(AdminPutTripRequestSchema.safeParse({ trip, baseVersion: 0 }).success).toBe(false)
  })
})

describe('ListAdminAuditQuerySchema', () => {
  it('defaults limit to 50 and accepts up to 200', () => {
    expect(ListAdminAuditQuerySchema.parse({})).toEqual({ limit: 50 })
    expect(ListAdminAuditQuerySchema.parse({ limit: '200' }).limit).toBe(200)
  })

  it('accepts a createdAt|id cursor and a bare datetime', () => {
    for (const before of ['2026-01-02T00:00:00.0000000Z|42', '2026-01-02T00:00:00Z']) {
      expect(ListAdminAuditQuerySchema.parse({ before }).before).toBe(before)
    }
    for (const before of ['2026-01-02T00:00:00Z|x', '2026-01-02T00:00:00Z|1|2', 'today|1']) {
      expect(ListAdminAuditQuerySchema.safeParse({ before }).success).toBe(false)
    }
  })

  it.each([{ limit: '201' }, { limit: '0' }, { limit: '1.5' }, { limit: 'x' }, { userId: 'nope' }, { before: 'today' }])(
    'rejects %o',
    (query) => {
      expect(ListAdminAuditQuerySchema.safeParse(query).success).toBe(false)
    },
  )
})
