// Vehicle garage shapes and validation rules.
import { z } from 'zod'
import {
  MPG_MAX,
  MPG_MIN,
  TANK_GALLONS_MAX,
  TANK_GALLONS_MIN,
  VEHICLES_MAX,
  VEHICLE_ID_PATTERN,
  VEHICLE_NAME_MAX_LENGTH,
} from './constants'

const NAME_MESSAGE = `name must be a string of at most ${VEHICLE_NAME_MAX_LENGTH} characters`
const MPG_MESSAGE = `mpg must be a number between ${MPG_MIN} and ${MPG_MAX}`
const TANK_MESSAGE = `tankGallons must be null or a number between ${TANK_GALLONS_MIN} and ${TANK_GALLONS_MAX}`
const ID_MESSAGE = 'vehicle id is invalid'
const LIST_MESSAGE = `vehicles must be an array of 1 to ${VEHICLES_MAX} vehicles`
const DEFAULT_MESSAGE = 'defaultVehicleId must be the id of one of the vehicles'
const GARAGE_MESSAGE = 'garage must be an object'

export const FuelTypeSchema = z.enum(['gasoline', 'diesel'], 'fuelType must be gasoline or diesel')

const VehicleProfileSchema = z.object({
  name: z.string(NAME_MESSAGE).trim().max(VEHICLE_NAME_MAX_LENGTH, NAME_MESSAGE),
  fuelType: FuelTypeSchema,
  mpg: z.number(MPG_MESSAGE).min(MPG_MIN, MPG_MESSAGE).max(MPG_MAX, MPG_MESSAGE),
  tankGallons: z
    .number(TANK_MESSAGE)
    .min(TANK_GALLONS_MIN, TANK_MESSAGE)
    .max(TANK_GALLONS_MAX, TANK_MESSAGE)
    .nullable(),
})

export const VehicleSchema = z.object(
  {
    id: z.string(ID_MESSAGE).regex(VEHICLE_ID_PATTERN, ID_MESSAGE),
    ...VehicleProfileSchema.shape,
  },
  'each vehicle must be an object',
)

// The length is checked before the elements are.
const VehicleListSchema = z
  .array(z.unknown(), LIST_MESSAGE)
  .min(1, LIST_MESSAGE)
  .max(VEHICLES_MAX, LIST_MESSAGE)
  .pipe(z.array(VehicleSchema))
  .refine((list) => new Set(list.map((v) => v.id)).size === list.length, 'vehicle ids must be unique')

export const VehicleGarageSchema = z
  .object({ vehicles: VehicleListSchema, defaultVehicleId: z.string(DEFAULT_MESSAGE) }, GARAGE_MESSAGE)
  .refine((g) => g.vehicles.some((v) => v.id === g.defaultVehicleId), {
    path: ['defaultVehicleId'],
    message: DEFAULT_MESSAGE,
  })

export const PutVehiclesRequestSchema = z.object({ garage: VehicleGarageSchema }, GARAGE_MESSAGE)

export type FuelType = z.infer<typeof FuelTypeSchema>
export type VehicleProfile = z.infer<typeof VehicleProfileSchema>
export type Vehicle = z.infer<typeof VehicleSchema>
export type VehicleGarage = z.infer<typeof VehicleGarageSchema>
