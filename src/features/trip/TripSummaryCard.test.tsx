import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TripSummaryCard } from './TripSummaryCard'

const totals = {
  tripTotalFuelCost: 0,
  tripTotalDistanceMeters: 0,
  tripTotalActualCost: 0,
  tripTotalActualGasCost: 0,
  tripTotalActualFoodCost: 0,
  tripTotalActualMiscCost: 0,
  tripFuelDelta: 0,
  formatDeltaCurrency: () => '$0.00',
} as unknown as Parameters<typeof TripSummaryCard>[0]['totals']

const pricing = {
  garage: { vehicles: [{ id: 'v1', name: 'Rig' }], defaultVehicleId: 'v1' },
  selectedTripVehicleId: 'v1',
  setTripVehicle: vi.fn(),
  fuelPriceBasisLabel: '',
} as unknown as Parameters<typeof TripSummaryCard>[0]['pricing']

const basis = (vehicleLocked: boolean) =>
  render(
    <TripSummaryCard
      stopCount={1}
      hasTrip
      totals={{ ...totals, tripTotalFuelCost: 10 }}
      pricing={{ ...pricing, fuelPriceBasisLabel: 'UT diesel' }}
      onManageVehicles={vi.fn()}
      vehicleLocked={vehicleLocked}
    />
  )

const select = (vehicleLocked?: boolean) => {
  render(
    <TripSummaryCard
      stopCount={0}
      hasTrip
      totals={totals}
      pricing={pricing}
      onManageVehicles={vi.fn()}
      vehicleLocked={vehicleLocked}
    />
  )
  return screen.getByLabelText('Vehicle for this trip') as HTMLSelectElement
}

afterEach(cleanup)

describe('TripSummaryCard vehicleLocked', () => {
  it('leaves the vehicle picker editable by default', () => {
    expect(select().disabled).toBe(false)
    expect(screen.queryByText("Locked while editing another user's trip")).toBeNull()
  })

  it('disables the vehicle picker and says why when locked', () => {
    expect(select(true).disabled).toBe(true)
    expect(screen.getByText("Locked while editing another user's trip")).toBeTruthy()
  })

  it('hides the fuel price basis only when locked', () => {
    basis(false)
    expect(screen.getByText('Fuel price basis')).toBeTruthy()
    cleanup()
    basis(true)
    expect(screen.queryByText('Fuel price basis')).toBeNull()
  })
})
