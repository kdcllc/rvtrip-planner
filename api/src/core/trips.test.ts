import { beforeEach, describe, expect, it } from 'vitest'
import { addMissingTrips, chooseCurrentTrip, listTrips, removeTrip, saveTrip } from './trips'
import type { StoredTripRow, TripsRepository } from './trips'

class FakeRepo implements TripsRepository {
  rows = new Map<string, StoredTripRow>()
  deleted = new Map<string, StoredTripRow>()
  selected = new Map<string, string | null>()
  private key = (u: string, t: string) => `${u}/${t}`
  listRows = async (userId: string) =>
    [...this.rows]
      .filter(([k]) => k.startsWith(`${userId}/`))
      .map(([k, row]) => ({ tripId: k.slice(userId.length + 1), ...row }))
  findRow = async (u: string, t: string) => this.rows.get(this.key(u, t)) ?? null
  currentTripId = async (u: string) => {
    const id = this.selected.get(u) ?? null
    return id !== null && this.deleted.has(this.key(u, id)) ? null : id
  }
  create = async (u: string, t: string, data: string) => {
    if (this.rows.has(this.key(u, t))) return false
    this.deleted.delete(this.key(u, t))
    this.rows.set(this.key(u, t), { data, version: 1 })
    return true
  }
  replace = async (u: string, t: string, data: string, base: number) => {
    if (this.rows.get(this.key(u, t))?.version !== base) return null
    this.rows.set(this.key(u, t), { data, version: base + 1 })
    return base + 1
  }
  createIfAbsent = (u: string, t: string, data: string) => this.create(u, t, data)
  setCurrentTripId = async (u: string, t: string | null) => {
    this.selected.set(u, t)
  }
  softRemove = async (u: string, t: string) => {
    if (!this.move(this.rows, this.deleted, this.key(u, t))) return false
    if (this.selected.get(u) === t) this.selected.set(u, null)
    return true
  }
  restore = async (u: string, t: string) => this.move(this.deleted, this.rows, this.key(u, t))
  listDeleted = async (u: string) =>
    [...this.deleted]
      .filter(([k]) => k.startsWith(`${u}/`))
      .map(([k, row]) => ({ tripId: k.slice(u.length + 1), name: String(JSON.parse(row.data).name), deletedAt: '2026-02-01' }))
  private move(from: Map<string, StoredTripRow>, to: Map<string, StoredTripRow>, key: string) {
    const row = from.get(key)
    if (!row) return false
    from.delete(key)
    to.set(key, row)
    return true
  }
}

const trip = { id: 't1', name: 'Trip', stops: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' }
const trip2 = { ...trip, id: 't2', name: 'Two' }
let repo: FakeRepo

beforeEach(() => {
  repo = new FakeRepo()
})

describe('listTrips', () => {
  it('returns an empty list and no selection for a new user', async () => {
    expect(await listTrips(repo, 'u1')).toEqual({ trips: [], currentTripId: null })
  })

  it('returns only the caller trips and skips unreadable rows', async () => {
    await repo.create('u1', 't1', JSON.stringify(trip))
    await repo.create('u1', 'broken', '{')
    await repo.create('u1', 'shape', '{"id":"shape"}')
    await repo.create('u2', 't2', JSON.stringify(trip2))
    await chooseCurrentTrip(repo, 'u1', 't1')
    expect(await listTrips(repo, 'u1')).toEqual({ trips: [{ trip, version: 1 }], currentTripId: 't1' })
  })

  it('clears a selection that points at no listed trip', async () => {
    await repo.create('u1', 't1', JSON.stringify(trip))
    await chooseCurrentTrip(repo, 'u1', 'gone')
    expect((await listTrips(repo, 'u1')).currentTripId).toBeNull()
  })
})

describe('saveTrip', () => {
  it('creates at version 1 and overwrites at the matching version', async () => {
    expect(await saveTrip(repo, 'u1', trip, null)).toEqual({ kind: 'saved', version: 1 })
    expect(await saveTrip(repo, 'u1', { ...trip, name: 'New' }, 1)).toEqual({ kind: 'saved', version: 2 })
    expect((await listTrips(repo, 'u1')).trips).toEqual([{ trip: { ...trip, name: 'New' }, version: 2 }])
  })

  it('reports a conflict with the stored trip on a stale version', async () => {
    await saveTrip(repo, 'u1', trip, null)
    expect(await saveTrip(repo, 'u1', { ...trip, name: 'Stale' }, 7)).toEqual({
      kind: 'conflict',
      current: { trip, version: 1 },
    })
    expect(repo.rows.get('u1/t1')).toEqual({ data: JSON.stringify(trip), version: 1 })
  })

  it('reports a conflict when creating an existing id', async () => {
    await saveTrip(repo, 'u1', trip, null)
    expect(await saveTrip(repo, 'u1', trip, null)).toEqual({ kind: 'conflict', current: { trip, version: 1 } })
  })

  it('reports a conflict with null when the trip is gone', async () => {
    expect(await saveTrip(repo, 'u1', trip, 3)).toEqual({ kind: 'conflict', current: null })
    expect(repo.rows.size).toBe(0)
  })
})

describe('removeTrip', () => {
  it('soft-deletes, so the trip can be restored', async () => {
    await saveTrip(repo, 'u1', trip, null)
    await removeTrip(repo, 'u1', 't1')
    expect((await listTrips(repo, 'u1')).trips).toEqual([])
    expect(await repo.restore('u1', 't1')).toBe(true)
    expect((await listTrips(repo, 'u1')).trips).toEqual([{ trip, version: 1 }])
  })

  it('deletes only the named trip and is idempotent', async () => {
    await saveTrip(repo, 'u1', trip, null)
    await saveTrip(repo, 'u1', trip2, null)
    await removeTrip(repo, 'u1', 't1')
    await removeTrip(repo, 'u1', 't1')
    expect([...repo.rows.keys()]).toEqual(['u1/t2'])
  })
})

describe('addMissingTrips', () => {
  it('imports new ids and skips existing and repeated ones without overwriting', async () => {
    await saveTrip(repo, 'u1', trip, null)
    const result = await addMissingTrips(repo, 'u1', [{ ...trip, name: 'Other' }, trip2, trip2])
    expect(result).toEqual({ imported: ['t2'], skipped: ['t1', 't2'] })
    expect(repo.rows.get('u1/t1')?.data).toBe(JSON.stringify(trip))
    expect(repo.rows.get('u1/t2')?.data).toBe(JSON.stringify(trip2))
  })

  it('returns empty lists for an empty import', async () => {
    expect(await addMissingTrips(repo, 'u1', [])).toEqual({ imported: [], skipped: [] })
  })
})

describe('chooseCurrentTrip', () => {
  it('stores and clears the selection', async () => {
    await chooseCurrentTrip(repo, 'u1', 't1')
    expect(await repo.currentTripId('u1')).toBe('t1')
    await chooseCurrentTrip(repo, 'u1', null)
    expect(await repo.currentTripId('u1')).toBeNull()
  })
})

describe('soft-deleted trips', () => {
  beforeEach(async () => {
    await saveTrip(repo, 'u1', trip, null)
    await chooseCurrentTrip(repo, 'u1', 't1')
    await repo.softRemove('u1', 't1')
  })

  it('hides the trip until it is restored', async () => {
    expect(await listTrips(repo, 'u1')).toEqual({ trips: [], currentTripId: null })
    expect(await repo.listDeleted('u1')).toMatchObject([{ tripId: 't1', name: 'Trip' }])
    expect(await repo.restore('u1', 't1')).toBe(true)
    expect((await listTrips(repo, 'u1')).trips).toEqual([{ trip, version: 1 }])
  })

  it('refuses an owner save with a conflict that has no current trip', async () => {
    expect(await saveTrip(repo, 'u1', { ...trip, name: 'Mine' }, 1)).toEqual({ kind: 'conflict', current: null })
    expect(repo.deleted.get('u1/t1')).toEqual({ data: JSON.stringify(trip), version: 1 })
  })

  it('is replaced when the owner creates the id again', async () => {
    expect(await saveTrip(repo, 'u1', trip, null)).toEqual({ kind: 'saved', version: 1 })
    expect(await repo.listDeleted('u1')).toEqual([])
  })
})
