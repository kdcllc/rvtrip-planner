import { act, renderHook, waitFor } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Trip, TripsState } from '../../domain/trip/types'
import { loadFuelPrices } from '../../services/gas/fuelPriceClient'
import { loadVehicleGarage } from '../../services/vehicle/vehiclesClient'
import { VehicleSettingsProvider } from '../../hooks/VehicleSettingsProvider'
import { gasPriceService } from '../../services/gas/gasPriceService'
import { useTripFuelPricing } from './useTripFuelPricing'

vi.mock('../../services/vehicle/vehiclesClient', () => ({
  loadVehicleGarage: vi.fn(),
  saveVehicleGarage: vi.fn(async () => ({ kind: 'success' })),
}))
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

type FuelResult = Awaited<ReturnType<typeof loadFuelPrices>>
type GarageResult = Awaited<ReturnType<typeof loadVehicleGarage>>

const fuelError = { kind: 'error', status: 500, error: 'none' } as unknown as FuelResult
const noGarage = { kind: 'success', data: { garage: null } } as unknown as GarageResult
const weekly = (price: number) =>
  ({
    kind: 'success',
    data: { points: [{ week: '2026-06-01', price }], latest: null },
  }) as unknown as FuelResult

const deferred = <T,>() => {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

/** Renders the hook over real trip state and counts each new trip object (= one save). */
const setupStateful = (storedCost: number | undefined, blankDistance = false) => {
  const initial = {
    currentTripId: 't1',
    trips: [
      {
        ...trip,
        stops: [
          {
            ...trip.stops[0],
            estimatedFuelCost: storedCost,
            ...(blankDistance && { distanceFromPreviousMeters: undefined }),
          },
        ],
      },
    ],
  } as TripsState
  const seen = new Set<Trip>()
  const view = renderHook(
    () => {
      const [state, setTripsState] = useState(initial)
      const currentTrip = state.trips[0]
      seen.add(currentTrip)
      const pricing = useTripFuelPricing({
        currentTrip,
        currentStops: currentTrip.stops,
        setTripsState,
      })
      return { pricing, currentTrip }
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <VehicleSettingsProvider debounceMs={10}>{children}</VehicleSettingsProvider>
      ),
    }
  )
  const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 40)))
  return { ...view, settle, writes: () => seen.size - 1 }
}

/** The cost the hook itself computes for the fixture stop with a $5 weekly price. */
const weeklyCost = async () => {
  vi.mocked(loadFuelPrices).mockResolvedValue(weekly(5))
  const view = setupStateful(undefined)
  await view.settle()
  const cost = view.result.current.currentTrip.stops[0].estimatedFuelCost
  view.unmount()
  localStorage.clear()
  return cost as number
}

beforeEach(() => {
  localStorage.clear()
  vi.mocked(loadFuelPrices).mockReset().mockResolvedValue(fuelError)
  vi.mocked(loadVehicleGarage).mockReset().mockResolvedValue(noGarage)
})

describe('useTripFuelPricing writes only real changes', () => {
  it('does not write while the weekly price is still loading over an up-to-date cost', async () => {
    const stored = await weeklyCost()
    const fuel = deferred<FuelResult>()
    vi.mocked(loadFuelPrices).mockReturnValue(fuel.promise)
    const view = setupStateful(stored)
    await view.settle()
    await act(async () => fuel.resolve(weekly(5)))
    await view.settle()
    expect(view.writes()).toBe(0)
  })

  it('does not write with the default vehicle while the server garage is loading', async () => {
    const stored = await weeklyCost()
    const garage = deferred<GarageResult>()
    vi.mocked(loadVehicleGarage).mockReturnValue(garage.promise)
    const view = setupStateful(Math.round(stored * 50) / 100)
    await view.settle()
    expect(view.writes()).toBe(0)
    const current = view.result.current.pricing.garage
    await act(async () =>
      garage.resolve({
        kind: 'success',
        data: {
          garage: { ...current, vehicles: current.vehicles.map((v) => ({ ...v, mpg: v.mpg * 2 })) },
        },
      } as unknown as GarageResult)
    )
    await view.settle()
    expect(view.writes()).toBe(0)
  })

  it('ignores a stored cost that differs by less than a cent', async () => {
    const stored = await weeklyCost()
    const view = setupStateful(stored + 0.001)
    await view.settle()
    expect(view.writes()).toBe(0)
  })

  it('clears the estimate once when its distance is blank', async () => {
    const view = setupStateful(50, true)
    await view.settle()
    expect(view.writes()).toBe(1)
    expect(view.result.current.currentTrip.stops[0].estimatedFuelCost).toBeUndefined()
  })

  it('keeps a blank-distance estimate while prices are unsettled', async () => {
    const garage = deferred<GarageResult>()
    vi.mocked(loadVehicleGarage).mockReturnValue(garage.promise)
    const view = setupStateful(50, true)
    await view.settle()
    expect(view.writes()).toBe(0)
    await act(async () => garage.resolve(noGarage))
    await view.settle()
    expect(view.writes()).toBe(1)
  })

  it('writes a changed price exactly once', async () => {
    const stored = await weeklyCost()
    const view = setupStateful(stored - 1)
    await view.settle()
    expect(view.writes()).toBe(1)
    expect(view.result.current.currentTrip.stops[0].estimatedFuelCost).toBe(stored)
  })
})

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

describe('useTripFuelPricing usesDefaultFuelPrice', () => {
  const nationalFrom = (source: string) =>
    vi.mocked(gasPriceService.getPriceForState).mockResolvedValueOnce({
      state: 'UT',
      pricePerGallon: 3.22,
      source,
      fetchedAt: '2026-06-01T00:00:00.000Z',
    })
  const settled = async () => {
    const view = setupStateful(undefined)
    await view.settle()
    expect(view.result.current.pricing.fuelPriceBasisLabel).not.toBe('')
    return view.result.current.pricing
  }

  it('is true when the built-in price priced a stop', async () => {
    nationalFrom('Hardcoded Fallback')
    expect((await settled()).usesDefaultFuelPrice).toBe(true)
  })

  it('is false for a national price, with the basis label unchanged', async () => {
    nationalFrom('FuelEconomy.gov (National Avg)')
    const pricing = await settled()
    expect(pricing.usesDefaultFuelPrice).toBe(false)
    expect(pricing.fuelPriceBasisLabel).toBe("Today's national average")
  })

  it('is false when EIA weekly prices cover the stop', async () => {
    nationalFrom('Hardcoded Fallback')
    vi.mocked(loadFuelPrices).mockResolvedValue(weekly(5))
    const pricing = await settled()
    expect(pricing.usesDefaultFuelPrice).toBe(false)
    expect(pricing.fuelPriceBasisLabel).toBe('Travel-week prices (EIA)')
  })

  it('stays false while the weekly price is still loading', async () => {
    nationalFrom('Hardcoded Fallback')
    vi.mocked(loadFuelPrices).mockReturnValue(deferred<FuelResult>().promise)
    expect((await settled()).usesDefaultFuelPrice).toBe(false)
  })
})
