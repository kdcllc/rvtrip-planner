import { beforeEach, describe, expect, it, vi } from 'vitest'

const { run, input } = vi.hoisted(() => ({ run: vi.fn(), input: vi.fn() }))

vi.mock('mssql', () => {
  class ConnectionPool {
    static parseConnectionString = () => ({})
    connect = async () => this
    request = () => ({ input, query: run })
  }
  return { default: { ConnectionPool, UniqueIdentifier: 'uid', Int: 'int', MAX: 'max', NVarChar: (size: number | string) => `nvarchar(${size})` } }
})

import { removeTrip } from '../core/trips'
import { tripsRepository as repo } from './tripsRepository'

process.env.SQL_CONNECTION_STRING = 'test'

const result = (recordset: unknown[] = [], rowsAffected: number[] = []) => ({ recordset, rowsAffected })
const sent = () => String(run.mock.calls[0][0]).replace(/\s+/g, ' ')

beforeEach(() => {
  run.mockReset()
  input.mockReset()
  run.mockResolvedValue(result())
})

describe('soft-deleted rows', () => {
  it.each([
    ['listRows', () => repo.listRows('u')],
    ['findRow', () => repo.findRow('u', 't')],
    ['replace', () => repo.replace('u', 't', '{}', 1)],
  ])('are excluded by %s', async (_name, call) => {
    await call()
    expect(sent()).toContain('AND deleted_at IS NULL')
  })

  it('are not resolved as the current trip', async () => {
    await repo.currentTripId('u')
    expect(sent()).toContain('NOT EXISTS')
    expect(sent()).toContain('t.trip_id = u.current_trip_id AND t.deleted_at IS NOT NULL')
  })

  it.each([
    ['create', () => repo.create('u', 't', '{}')],
    ['createIfAbsent', () => repo.createIfAbsent('u', 't', '{}')],
  ])('are replaced by %s, a live row is not', async (_name, call) => {
    run.mockResolvedValue(result([], [0, 1]))
    expect(await call()).toBe(true)
    expect(sent()).toContain('WHERE NOT EXISTS')
    expect(sent()).toMatch(/UPDATE dbo\.user_trips SET data = @data, version = 1, .*deleted_at = NULL WHERE [^;]*deleted_at IS NOT NULL/)
    run.mockResolvedValue(result([], [0, 0]))
    expect(await call()).toBe(false)
    run.mockRejectedValueOnce({ number: 2627 })
    expect(await call()).toBe(false)
  })
})

describe('owner delete', () => {
  it('keeps the row with deleted_at set, and an admin restore brings it back', async () => {
    run.mockResolvedValue(result([], [1, 1]))
    await removeTrip(repo, 'u', 't')
    expect(sent()).not.toContain('DELETE FROM')
    expect(sent()).toContain('UPDATE dbo.user_trips SET deleted_at = SYSUTCDATETIME()')
    expect(sent()).toContain('current_trip_id = NULL')
    run.mockResolvedValue(result([], [1]))
    expect(await repo.restore('u', 't')).toBe(true)
  })
})

describe('unreadable rows', () => {
  it('listRows carries the trip id of each row', async () => {
    run.mockResolvedValue(result([{ trip_id: 't', data: '{', version: 1 }]))
    expect(await repo.listRows('u')).toEqual([{ tripId: 't', data: '{', version: 1 }])
  })

  it('listDeleted reads a name only from valid JSON, so a corrupt row cannot fail the query', async () => {
    await repo.listDeleted('u')
    expect(sent()).toContain("CASE WHEN ISJSON(data) = 1 THEN JSON_VALUE(data, '$.name') END AS name")
  })
})

describe('admin soft delete', () => {
  it('softRemove marks a live row and clears the selection', async () => {
    run.mockResolvedValue(result([], [1, 1]))
    expect(await repo.softRemove('u', 't')).toBe(true)
    expect(sent()).toContain('SET deleted_at = SYSUTCDATETIME()')
    expect(sent()).toContain('current_trip_id = NULL')
    run.mockResolvedValue(result([], [0, 0]))
    expect(await repo.softRemove('u', 't')).toBe(false)
  })

  it('restore clears the mark on a deleted row only', async () => {
    run.mockResolvedValue(result([], [1]))
    expect(await repo.restore('u', 't')).toBe(true)
    expect(sent()).toContain('SET deleted_at = NULL')
    expect(sent()).toContain('deleted_at IS NOT NULL')
    run.mockResolvedValue(result([], [0]))
    expect(await repo.restore('u', 't')).toBe(false)
  })

  it.each([
    ['softRemove', 'delete_trip', () => repo.softRemove('u', 't', { adminUserId: 'a', adminEmail: 'a@x.y', action: 'delete_trip' })],
    ['restore', 'restore_trip', () => repo.restore('u', 't', { adminUserId: 'a', adminEmail: 'a@x.y', action: 'restore_trip' })],
  ])('%s writes its %s row in the same transaction, only when a row changed', async (_name, _action, call) => {
    run.mockResolvedValue(result([{ changed: 1 }]))
    expect(await call()).toBe(true)
    expect(sent()).toMatch(
      /^SET XACT_ABORT ON; BEGIN TRAN; UPDATE dbo\.user_trips [^;]*; DECLARE @changed int = @@ROWCOUNT; IF @changed > 0 INSERT INTO dbo\.admin_audit .*COMMIT; SELECT @changed AS changed;$/,
    )
    run.mockResolvedValue(result([{ changed: 0 }]))
    expect(await call()).toBe(false)
  })

  it('binds the audit values with the admin_audit column widths', async () => {
    await repo.softRemove('u', 't', { adminUserId: 'a', adminEmail: 'a@x.y', action: 'delete_trip' })
    expect(input).toHaveBeenCalledWith('adminEmail', 'nvarchar(320)', 'a@x.y')
    expect(input).toHaveBeenCalledWith('action', 'nvarchar(40)', 'delete_trip')
  })

  it('listDeleted returns only deleted rows with ISO dates', async () => {
    run.mockResolvedValue(result([{ trip_id: 't', name: null, deleted_at: new Date('2026-02-01T00:00:00Z') }]))
    expect(await repo.listDeleted('u')).toEqual([{ tripId: 't', name: '', deletedAt: '2026-02-01T00:00:00.000Z' }])
    expect(sent()).toContain('deleted_at IS NOT NULL')
  })
})
