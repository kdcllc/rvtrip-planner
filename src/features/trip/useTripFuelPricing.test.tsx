import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Trip } from '../../domain/trip/types'
import { VehicleSettingsProvider } from '../../hooks/VehicleSettingsProvider'
import { useTripFuelPricing } from './useTripFuelPricing'

vi.mock('../../hooks/useVehicleProfileSync', () => ({ useVehicleProfileSync: () => {} }))
vi.mock('../../services/gas/gasPriceService', () => ({
  gasPriceService: {
    getPriceForState: vi.fn(async () => ({ state: 'UT', pricePerGallon: 4, source: 'test' })),
  },
}))
vi.mock('../../services/gas/fuelPriceClient', () => ({
  loadFuelPrices: vi.fn(async () => ({ kind: 'error', status: 500, error: 'none' })),
}))

const trip = {
  id: 't1',
  name: 'T',
  stops: [
    {
      id: 'a',
      address: 'Moab, UT',
      location: { lat: 38, lng: -109 },
      startDate: '2026-06-01',
      endDate: '2026-06-02',
      distanceFromPreviousMeters: 160934,
      estimatedFuelCost: 999,
    },
  ],
} as unknown as Trip

const setup = (persistDerived?: boolean) => {
  const setTripsState = vi.fn()
  const view = renderHook(
    () =>
      useTripFuelPricing({
        currentTrip: trip,
        currentStops: trip.stops,
        setTripsState,
        persistDerived,
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <VehicleSettingsProvider>{children}</VehicleSettingsProvider>
      ),
    }
  )
  return { ...view, setTripsState }
}

beforeEach(() => localStorage.clear())

describe('useTripFuelPricing persistDerived', () => {
  it('writes recalculated costs into the trip by default', async () => {
    const { setTripsState } = setup()
    await waitFor(() => expect(setTripsState).toHaveBeenCalled())
  })

  it('never writes into the trip when false', async () => {
    const { result, setTripsState } = setup(false)
    await waitFor(() => expect(result.current.fuelPriceBasisLabel).not.toBe(''))
    expect(setTripsState).not.toHaveBeenCalled()
  })
})
