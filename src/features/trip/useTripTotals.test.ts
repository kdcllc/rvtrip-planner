import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { TripStop } from '../../domain/trip/types'
import { useTripTotals } from './useTripTotals'

const stop = (over: Partial<TripStop>) =>
  ({ id: 's', startDate: '', endDate: '', ...over }) as TripStop

const EMPTY: TripStop[] = []
const STOPS = [
  stop({
    id: 'a', startDate: '2026-06-01', endDate: '2026-06-03', nightlyCost: 40,
    estimatedFuelCost: 50, distanceFromPreviousMeters: 1000,
    actualGasCost: 60.1, actualFoodCost: 20, actualMiscCost: 5,
  }),
  stop({
    id: 'b', startDate: '2026-06-03', endDate: '2026-06-04', nightlyCost: 30,
    estimatedFuelCost: 25, distanceFromPreviousMeters: 2500,
    actualGasCost: 30.2, actualFoodCost: 10, actualMiscCost: 2,
  }),
]

describe('useTripTotals', () => {
  it('returns zero totals for an empty trip', () => {
    const { result } = renderHook(() => useTripTotals(EMPTY))
    const { formatDeltaCurrency, ...totals } = result.current
    expect(formatDeltaCurrency(totals.tripFuelDelta)).toBe('$0.00')
    expect(Object.values(totals)).toEqual([0, 0, 0, 0, 0, 0, 0, 0])
  })

  it('sums nightly, gas, food and misc costs across stops', () => {
    const { result } = renderHook(() => useTripTotals(STOPS))
    expect(result.current).toMatchObject({
      tripTotalFuelCost: 75,
      tripTotalDistanceMeters: 3500,
      tripTotalAccommodationCost: 110,
      tripTotalActualGasCost: expect.closeTo(90.3, 5),
      tripTotalActualFoodCost: 30,
      tripTotalActualMiscCost: 7,
      tripTotalActualCost: 127.3,
      tripFuelDelta: 15.3,
    })
  })

  it('formats positive, negative and zero deltas with a sign', () => {
    const { result } = renderHook(() => useTripTotals(EMPTY))
    const format = result.current.formatDeltaCurrency
    expect(format(12.5)).toBe('+$12.50')
    expect(format(-3)).toBe('-$3.00')
    expect(format(0)).toBe('$0.00')
  })
})
