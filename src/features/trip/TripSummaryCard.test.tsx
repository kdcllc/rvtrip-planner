import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
  usesDefaultFuelPrice: false,
} as unknown as Parameters<typeof TripSummaryCard>[0]['pricing']

const openDetails = () => fireEvent.click(screen.getByRole('button', { name: 'Trip details' }))

const basis = (vehicleLocked: boolean) => {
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
  openDetails()
}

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

const full = {
  tripTotalFuelCost: 123.4,
  tripTotalDistanceMeters: 160934,
  tripTotalActualCost: 11,
  tripTotalActualGasCost: 22,
  tripTotalActualFoodCost: 33,
  tripTotalActualMiscCost: 44,
  tripFuelDelta: 5,
  formatDeltaCurrency: (n: number) => `+$${n.toFixed(2)}`,
} as unknown as Parameters<typeof TripSummaryCard>[0]['totals']

describe('TripSummaryCard contents', () => {
  const show = (props: Partial<Parameters<typeof TripSummaryCard>[0]> = {}) =>
    render(
      <TripSummaryCard
        stopCount={3}
        hasTrip
        totals={full}
        pricing={{ ...pricing, fuelPriceBasisLabel: 'UT diesel' }}
        onManageVehicles={vi.fn()}
        {...props}
      />
    )
  const valueOf = (label: string) =>
    screen.getByText(label).parentElement?.querySelector('strong')?.textContent

  it('shows the three primary values with details collapsed by default', () => {
    show()
    expect(valueOf('Stops')).toBe('3')
    expect(valueOf('Total Distance')).toMatch(/100/)
    expect(valueOf('Estimated Fuel Cost')).toBe('$123.40')
    expect(
      screen.getByRole('button', { name: 'Trip details' }).getAttribute('aria-expanded')
    ).toBe('false')
    expect(screen.queryByText('Maps')).toBeNull()
    expect(screen.queryByText('Actual Gas')).toBeNull()
  })

  it('shows every remaining field when expanded, and collapses again', () => {
    show()
    openDetails()
    const expected = {
      Maps: 'OpenStreetMap',
      Weather: 'Hybrid (NOAA+Climate)',
      'Fuel price basis': 'UT diesel',
      'Actual Stop Expenses': '$11.00',
      'Actual Gas': '$22.00',
      'Actual Food': '$33.00',
      'Actual Misc': '$44.00',
      'Fuel Delta (Est vs Actual)': '+$5.00',
    }
    for (const [label, value] of Object.entries(expected)) expect(valueOf(label)).toBe(value)
    openDetails()
    expect(screen.queryByText('Maps')).toBeNull()
  })

  it('shows placeholders and no vehicle row without a trip', () => {
    show({ hasTrip: false, stopCount: 0, totals })
    expect(valueOf('Total Distance')).toBe('N/A')
    expect(valueOf('Estimated Fuel Cost')).toBe('Data not available')
    expect(screen.queryByLabelText('Vehicle for this trip')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Manage vehicles' })).toBeNull()
  })

  it('reports a vehicle change and opens the vehicle manager', () => {
    const setTripVehicle = vi.fn()
    const onManageVehicles = vi.fn()
    show({
      onManageVehicles,
      pricing: {
        ...pricing,
        setTripVehicle,
        garage: {
          ...pricing.garage,
          vehicles: [...pricing.garage.vehicles, { ...pricing.garage.vehicles[0], id: 'v2' }],
        },
      },
    })
    fireEvent.change(screen.getByLabelText('Vehicle for this trip'), { target: { value: 'v2' } })
    expect(setTripVehicle).toHaveBeenCalledWith('v2')
    fireEvent.click(screen.getByRole('button', { name: 'Manage vehicles' }))
    expect(onManageVehicles).toHaveBeenCalledTimes(1)
  })
})

describe('TripSummaryCard default price hint', () => {
  const hint = (usesDefaultFuelPrice: boolean, cost = 10, vehicleLocked = false) => {
    cleanup()
    render(
      <TripSummaryCard
        stopCount={1}
        hasTrip
        totals={{ ...totals, tripTotalFuelCost: cost }}
        pricing={{ ...pricing, usesDefaultFuelPrice }}
        onManageVehicles={vi.fn()}
        vehicleLocked={vehicleLocked}
      />
    )
    return screen.queryByText('Estimated with a default price')
  }

  it('shows next to the fuel cost when the default price was used', () => {
    expect(hint(true)?.parentElement?.textContent).toContain('$10.00')
  })

  it('is hidden without the default price, without a cost, or when locked', () => {
    expect(hint(false)).toBeNull()
    expect(hint(true, 0)).toBeNull()
    expect(hint(true, 10, true)).toBeNull()
  })
})
