import { beforeAll, describe, expect, it } from 'vitest'
import { buildStays } from './stays'
import type { TripStop } from './types'

const stop = (id: string, startDate: string, endDate: string): TripStop => ({
  id,
  label: id.toUpperCase(),
  address: `${id} address`,
  startDate,
  endDate,
})

const summary = (stops: TripStop[]) =>
  buildStays(stops).rows.map((row) => [row.kind, row.kind === 'gap' ? '' : row.id, row.nights])

describe('buildStays', () => {
  beforeAll(() => {
    // The suite pins TZ=America/New_York; fail loudly if DST is not observed
    expect(new Date(2026, 2, 8, 12).getTimezoneOffset()).not.toBe(
      new Date(2026, 2, 7, 12).getTimezoneOffset()
    )
  })

  it('orders a 5-stop trip by date with one gap row and header totals', () => {
    const stays = buildStays([
      stop('c', '2026-10-02', '2026-10-02'),
      stop('a', '2026-09-26', '2026-09-30'),
      stop('e', '2026-10-04', '2026-10-05'),
      stop('b', '2026-09-30', '2026-10-02'),
      stop('d', '2026-10-02', '2026-10-03'),
    ])
    expect(
      stays.rows.map((row) => [row.kind, row.kind === 'gap' ? '' : row.id, row.nights])
    ).toEqual([
      ['stay', 'a', 4],
      ['stay', 'b', 2],
      ['drive-through', 'c', 0],
      ['stay', 'd', 1],
      ['gap', '', 1],
      ['stay', 'e', 1],
    ])
    expect(stays.rows[4]).toMatchObject({ startDate: '2026-10-03', endDate: '2026-10-04' })
    expect(stays.totalNights).toBe(8)
    expect(stays.placeCount).toBe(4)
  })

  it('counts nights and gaps across the March DST change', () => {
    expect(
      summary([stop('a', '2026-03-07', '2026-03-09'), stop('b', '2026-03-10', '2026-03-11')])
    ).toEqual([
      ['stay', 'a', 2],
      ['gap', '', 1],
      ['stay', 'b', 1],
    ])
    expect(summary([stop('a', '2026-03-08', '2026-03-09')])).toEqual([['stay', 'a', 1]])
  })

  it('flags overlaps, counts shared nights once and reports no false gap', () => {
    const stays = buildStays([
      stop('a', '2026-06-01', '2026-06-10'),
      stop('b', '2026-06-02', '2026-06-03'),
      stop('c', '2026-06-05', '2026-06-06'),
      stop('d', '2026-06-10', '2026-06-11'),
    ])
    expect(stays.rows.map((row) => row.kind !== 'gap' && row.overlap)).toEqual([
      false,
      true,
      true,
      false,
    ])
    expect(stays.totalNights).toBe(10)
  })

  it('keeps undated stops apart in itinerary order', () => {
    const stays = buildStays([stop('z', '', ''), stop('a', '2026-06-01', ''), stop('m', '2026-06-01', '2026-06-02')])
    expect(stays.undated.map((s) => s.id)).toEqual(['z', 'a'])
    expect(stays.rows).toHaveLength(1)
  })
})
