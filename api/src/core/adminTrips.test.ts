import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteUserTrip, editUserTrip, restoreUserTrip, viewUserTrip, viewUserTrips } from './adminTrips'
import type { AdminTripsDeps } from './adminTrips'
import type { TripsRepository } from './trips'

const USER = '00000000-0000-0000-0000-00000000000c'
const trip = { id: 't1', name: 'Alaska', stops: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' }
const row = { data: JSON.stringify(trip), version: 2 }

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
const deps: AdminTripsDeps = { trips: repo as unknown as TripsRepository, findUser, audit }
const changes = [repo.create, repo.replace, repo.softRemove, repo.restore, repo.setCurrentTripId]

beforeEach(() => {
  vi.resetAllMocks()
  findUser.mockResolvedValue({ id: USER, email: 'pat@x.y', status: 'deleted' })
  repo.listRows.mockResolvedValue([row])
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
    expect(audit).toHaveBeenCalledWith('edit_trip', { userId: USER, tripId: 't1', detail: 'version 3' })
    expect(repo.setCurrentTripId).not.toHaveBeenCalled()
  })

  it('requires the exact trip name, trimmed and case-sensitive', async () => {
    for (const name of ['alaska', 'Alask', '']) {
      expect(await deleteUserTrip(deps, USER, 't1', name)).toMatchObject({ status: 400, code: 'CONFIRMATION_MISMATCH' })
    }
    expect(repo.softRemove).not.toHaveBeenCalled()
    expect(audit).not.toHaveBeenCalled()
    expect(await deleteUserTrip(deps, USER, 't1', ' Alaska ')).toEqual({ ok: true, value: null })
    expect(repo.softRemove).toHaveBeenCalledWith(USER, 't1')
    expect(audit).toHaveBeenCalledWith('delete_trip', { userId: USER, tripId: 't1' })
  })

  it('restores only a soft-deleted trip', async () => {
    expect(await restoreUserTrip(deps, USER, 't1')).toMatchObject({ status: 404, missing: 'trip' })
    expect(repo.restore).not.toHaveBeenCalled()
    expect(await calls.restore(USER)).toEqual({ ok: true, value: null })
    expect(audit).toHaveBeenCalledWith('restore_trip', { userId: USER, tripId: 't9' })
  })

  it.each(['edit', 'delete', 'restore'] as const)('%s changes nothing when the audit row fails', async (name) => {
    audit.mockRejectedValue(new Error('down'))
    await expect(calls[name](USER)).rejects.toThrow('down')
    for (const f of changes) expect(f).not.toHaveBeenCalled()
  })
})
