import { describe, expect, it } from 'vitest'
import { VEHICLES_MAX } from './constants'
import { formatZodError } from './errors'
import { VehicleGarageSchema } from './vehicle'

const v1 = { id: 'v1', name: 'Rig', fuelType: 'diesel', mpg: 9.5, tankGallons: 80 }
const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...v1, id: `v${i}` }))
const garageOf = (vehicles: unknown[], defaultVehicleId = 'v0') => ({ vehicles, defaultVehicleId })
const withV = (patch: Record<string, unknown>) => ({ vehicles: [{ ...v1, ...patch }], defaultVehicleId: 'v1' })

function failure(input: unknown): string | null {
  const result = VehicleGarageSchema.safeParse(input)
  return result.success ? null : formatZodError(result.error)
}

describe('VehicleGarageSchema', () => {
  it.each([[1], [VEHICLES_MAX]])('accepts %i vehicles at the field bounds', (n) => {
    const vehicles = many(n).map((v, i) => ({
      ...v,
      name: 'n'.repeat(80),
      mpg: i % 2 ? 5 : 100,
      tankGallons: i % 2 ? 300 : 1,
    }))
    expect(VehicleGarageSchema.parse(garageOf(vehicles))).toEqual(garageOf(vehicles))
  })

  it.each([[0], [VEHICLES_MAX + 1]])('rejects a list of %i vehicles', (n) => {
    expect(failure(garageOf(many(n)))).toBe('vehicles: vehicles must be an array of 1 to 10 vehicles')
  })

  it.each([
    ['id pattern', { id: 'bad id!' }, 'vehicles.0.id: vehicle id is invalid'],
    ['name length', { name: 'n'.repeat(81) }, 'vehicles.0.name: name must be a string of at most 80 characters'],
    ['fuelType', { fuelType: 'electric' }, 'vehicles.0.fuelType: fuelType must be gasoline or diesel'],
    ['mpg below', { mpg: 4.9 }, 'vehicles.0.mpg: mpg must be a number between 5 and 100'],
    ['mpg above', { mpg: 100.1 }, 'vehicles.0.mpg: mpg must be a number between 5 and 100'],
    ['tank below', { tankGallons: 0.9 }, 'vehicles.0.tankGallons: tankGallons must be null or a number between 1 and 300'],
    ['tank above', { tankGallons: 301 }, 'vehicles.0.tankGallons: tankGallons must be null or a number between 1 and 300'],
    ['tank missing', { tankGallons: undefined }, 'vehicles.0.tankGallons: tankGallons must be null or a number between 1 and 300'],
  ])('rejects a bad %s', (_rule, patch, message) => {
    expect(failure(withV(patch))).toBe(message)
  })

  it('rejects duplicate ids', () => {
    expect(failure(garageOf([v1, v1], 'v1'))).toBe('vehicles: vehicle ids must be unique')
  })

  it('reports shape, duplicate-id and default faults together, in that order', () => {
    const result = VehicleGarageSchema.safeParse(garageOf([{ ...v1, mpg: 'x' }, v1], 'nope'))
    expect(result.error?.issues.map((i) => i.path.join('.'))).toEqual(['vehicles.0.mpg', 'vehicles', 'defaultVehicleId'])
    expect(result.error?.issues[1]?.message).toBe('vehicle ids must be unique')
  })

  it('rejects a default that names no vehicle', () => {
    expect(failure(garageOf(many(1), 'nope'))).toBe(
      'defaultVehicleId: defaultVehicleId must be the id of one of the vehicles',
    )
  })
})
