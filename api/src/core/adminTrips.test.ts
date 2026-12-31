import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteUserTrip, editUserTrip, restoreUserTrip, viewUserTrip, viewUserTrips } from './adminTrips'
import type { AdminTripsDeps } from './adminTrips'
import type { TripsRepository } from './trips'

const USER = '00000000-0000-0000-0000-00000000000c'
const trip = { id: 't1', name: 'Alaska', stops: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' }
const row = { tripId: 't1', data: JSON.stringify(trip), version: 2 }
const broken = { tripId: 'b1', data: '{', version: 1 }
const misshapen = { tripId: 'b2', data: '{"name":"Yukon"}', version: 1 }

const repo = {
  listRows: vi.fn(),
  findRow: vi.fn(),
  currentTripId: vi.fn(),
  create: vi.fn(),
  replace: vi.fn(),
  setCurrentTripId: vi.fn(),
  softRemove: vi.fn(),
  restore: vi.fn(),
  listDeleted: vi.fn(),
}
const findUser = vi.fn()
const audit = vi.fn()
const admin = { id: 'a1', email: 'a@x.y' }
const deps: AdminTripsDeps = { trips: repo as unknown as TripsRepository, admin, findUser, audit }
const audited = (action: string) => ({ adminUserId: 'a1', adminEmail: 'a@x.y', action })
const changes = [repo.create, repo.replace, repo.softRemove, repo.restore, repo.setCurrentTripId]

beforeEach(() => {
  vi.resetAllMocks()
  findUser.mockResolvedValue({ id: USER, email: 'pat@x.y', status: 'deleted' })
  repo.listRows.mockResolvedValue([row])
  repo.findRow.mockResolvedValue(row)
  repo.currentTripId.mockResolvedValue('t1')
  repo.listDeleted.mockResolvedValue([{ tripId: 't9', name: 'Old', deletedAt: '2026-02-01' }])
  repo.replace.mockResolvedValue(3)
  repo.softRemove.mockResolvedValue(true)
  repo.restore.mockResolvedValue(true)
})

const calls = {
  view: (id: string) => viewUserTrips(deps, id),
  viewOne: (id: string) => viewUserTrip(deps, id, 't1'),
  edit: (id: string) => editUserTrip(deps, id, trip, 2),
  delete: (id: string) => deleteUserTrip(deps, id, 't1', 'Alaska'),
  restore: (id: string) => restoreUserTrip(deps, id, 't9'),
}

describe('admin trips', () => {
  it.each(Object.entries(calls))('%s: unknown, purged or malformed user is 404', async (_name, call) => {
    findUser.mockResolvedValue(null)
    for (const id of [USER, 'nope']) expect(await call(id)).toMatchObject({ status: 404, missing: 'user' })
    expect(findUser).toHaveBeenCalledTimes(1)
    expect(audit).not.toHaveBeenCalled()
    for (const f of changes) expect(f).not.toHaveBeenCalled()
  })

  it('lists live and deleted trips of a soft-deleted user, audited', async () => {
    expect(await calls.view(USER)).toEqual({
      ok: true,
      value: {
        trips: [{ trip, version: 2 }],
        currentTripId: 't1',
        owner: { id: USER, email: 'pat@x.y' },
        deletedTrips: [{ id: 't9', name: 'Old', deletedAt: '2026-02-01' }],
        unreadableTrips: [],
      },
    })
    expect(audit).toHaveBeenCalledWith('view_trips', { userId: USER })
  })

  it('returns one trip, or 404', async () => {
    expect(await calls.viewOne(USER)).toEqual({ ok: true, value: { trip, version: 2 } })
    expect(audit).toHaveBeenCalledWith('view_trip', { userId: USER, tripId: 't1' })
    expect(await viewUserTrip(deps, USER, 'zz')).toMatchObject({ status: 404, missing: 'trip' })
  })

  it('saves an edit without touching the selection, audited with the new version', async () => {
    expect(await calls.edit(USER)).toEqual({ ok: true, value: { kind: 'saved', version: 3 } })
    expect(audit).toHaveBeenCalledWith('edit_trip', { userId: USER, tripId: 't1', detail: 'attempted, version 3' })
    expect(repo.setCurrentTripId).not.toHaveBeenCalled()
  })

  it('writes no audit row for a save that ends in a conflict', async () => {
    expect(await editUserTrip(deps, USER, trip, 1)).toEqual({
      ok: true,
      value: { kind: 'conflict', current: { trip, version: 2 } },
    })
    repo.create.mockResolvedValue(false)
    expect(await editUserTrip(deps, USER, trip, null)).toMatchObject({ value: { kind: 'conflict' } })
    expect(audit).not.toHaveBeenCalled()
    for (const f of changes) expect(f).not.toHaveBeenCalled()
  })

  it('lists unreadable trips apart from the readable ones', async () => {
    repo.listRows.mockResolvedValue([row, broken, misshapen])
    expect(await calls.view(USER)).toMatchObject({
      ok: true,
      value: {
        trips: [{ trip, version: 2 }],
        unreadableTrips: [
          { id: 'b1', name: null },
          { id: 'b2', name: 'Yukon' },
        ],
      },
    })
  })

  it('refuses to preview an unreadable trip', async () => {
    repo.listRows.mockResolvedValue([broken])
    expect(await viewUserTrip(deps, USER, 'b1')).toMatchObject({ status: 422, code: 'UNREADABLE_TRIP' })
    expect(audit).not.toHaveBeenCalled()
  })

  it.each([
    ['the trip id when no name is stored', broken, 'b1'],
    ['the stored name when present', misshapen, 'Yukon'],
  ])('deletes an unreadable trip confirmed by %s', async (_label, stored, confirm) => {
    repo.listRows.mockResolvedValue([stored])
    expect(await deleteUserTrip(deps, USER, stored.tripId, 'nope')).toMatchObject({ code: 'CONFIRMATION_MISMATCH' })
    expect(await deleteUserTrip(deps, USER, stored.tripId, confirm)).toEqual({ ok: true, value: null })
    expect(repo.softRemove).toHaveBeenCalledWith(USER, stored.tripId, audited('delete_trip'))
  })

  it('restores a deleted unreadable trip', async () => {
    repo.listDeleted.mockResolvedValue([{ tripId: 'b1', name: '', deletedAt: '2026-02-01' }])
    expect(await restoreUserTrip(deps, USER, 'b1')).toEqual({ ok: true, value: null })
  })

  it('requires the exact trip name, trimmed and case-sensitive', async () => {
    for (const name of ['alaska', 'Alask', '']) {
      expect(await deleteUserTrip(deps, USER, 't1', name)).toMatchObject({ status: 400, code: 'CONFIRMATION_MISMATCH' })
    }
    expect(repo.softRemove).not.toHaveBeenCalled()
    expect(audit).not.toHaveBeenCalled()
    expect(await deleteUserTrip(deps, USER, 't1', ' Alaska ')).toEqual({ ok: true, value: null })
    expect(repo.softRemove).toHaveBeenCalledWith(USER, 't1', audited('delete_trip'))
    expect(audit).not.toHaveBeenCalled()
  })

  it('restores only a soft-deleted trip', async () => {
    expect(await restoreUserTrip(deps, USER, 't1')).toMatchObject({ status: 404, missing: 'trip' })
    expect(repo.restore).not.toHaveBeenCalled()
    expect(await calls.restore(USER)).toEqual({ ok: true, value: null })
    expect(repo.restore).toHaveBeenCalledWith(USER, 't9', audited('restore_trip'))
    expect(audit).not.toHaveBeenCalled()
  })

  it('edit changes nothing when the audit row fails', async () => {
    audit.mockRejectedValue(new Error('down'))
    await expect(calls.edit(USER)).rejects.toThrow('down')
    for (const f of changes) expect(f).not.toHaveBeenCalled()
  })

  it.each(['delete', 'restore'] as const)('%s that changes nothing is 404 and writes no audit row', async (name) => {
    repo.softRemove.mockResolvedValue(false)
    repo.restore.mockResolvedValue(false)
    expect(await calls[name](USER)).toMatchObject({ status: 404, missing: 'trip' })
    expect(audit).not.toHaveBeenCalled()
  })

  it.each(['delete', 'restore'] as const)('%s fails when its audited transaction fails', async (name) => {
    repo.softRemove.mockRejectedValue(new Error('down'))
    repo.restore.mockRejectedValue(new Error('down'))
    await expect(calls[name](USER)).rejects.toThrow('down')
  })
})
