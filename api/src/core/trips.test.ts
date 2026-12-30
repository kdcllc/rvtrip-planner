import { beforeEach, describe, expect, it } from 'vitest'
import { addMissingTrips, chooseCurrentTrip, listTrips, removeTrip, saveTrip } from './trips'
import type { StoredTripRow, TripsRepository } from './trips'

class FakeRepo implements TripsRepository {
  rows = new Map<string, StoredTripRow>()
  selected = new Map<string, string | null>()
  private key = (u: string, t: string) => `${u}/${t}`
  listRows = async (userId: string) =>
    [...this.rows].filter(([k]) => k.startsWith(`${userId}/`)).map(([, row]) => row)
  findRow = async (u: string, t: string) => this.rows.get(this.key(u, t)) ?? null
  currentTripId = async (u: string) => this.selected.get(u) ?? null
  create = async (u: string, t: string, data: string) => {
    if (this.rows.has(this.key(u, t))) return false
    this.rows.set(this.key(u, t), { data, version: 1 })
    return true
  }
  replace = async (u: string, t: string, data: string, base: number) => {
    if (this.rows.get(this.key(u, t))?.version !== base) return null
    this.rows.set(this.key(u, t), { data, version: base + 1 })
    return base + 1
  }
  remove = async (u: string, t: string) => {
    this.rows.delete(this.key(u, t))
  }
  createIfAbsent = (u: string, t: string, data: string) => this.create(u, t, data)
  setCurrentTripId = async (u: string, t: string | null) => {
    this.selected.set(u, t)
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
