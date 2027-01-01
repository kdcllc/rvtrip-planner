// Trip shapes and the request/read schemas built from them.
import { z } from 'zod'
import { MAX_ID_LENGTH, MAX_IMPORT_TRIPS, VEHICLE_ID_PATTERN } from './constants'

const TripStopStatusSchema = z.enum(['idle', 'geocoding', 'ready', 'error'])
const TripStopSourceNameSchema = z.enum([
  'RV Life',
  'Hipcamp',
  'Campendium',
  'Harvest Hosts',
  'RV Parky',
  'Recreation.gov',
  'SC State Parks',
  'NC State Parks',
  'Other',
])
const ReservationStatusSchema = z.enum(['reserved', 'unreserved'])

export const TripStopSourceSchema = z.object({
  name: TripStopSourceNameSchema,
  url: z.string().optional(),
  siteType: z.string().optional(),
})

export const TripStopSchema = z.object({
  id: z.string(),
  label: z.string(),
  address: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  checkInTime: z.string().optional(),
  checkOutTime: z.string().optional(),
  note: z.string().optional(),
  source: TripStopSourceSchema.optional(),
  location: z.object({ lat: z.number(), lng: z.number() }).optional(),
  status: TripStopStatusSchema.optional(),
  manualEntry: z.boolean().optional(),
  distanceFromPreviousMeters: z.number().optional(),
  durationFromPreviousSeconds: z.number().nonnegative().optional(),
  estimatedFuelCost: z.number().optional(),
  // Reservation fields
  reservationStatus: ReservationStatusSchema.optional(),
  confirmationNumber: z.string().optional(),
  siteNumber: z.string().optional(),
  contactPhone: z.string().optional(),
  nightlyCost: z.number().optional(),
  actualGasCost: z.number().optional(),
  actualFoodCost: z.number().optional(),
  actualMiscCost: z.number().optional(),
})

export const TripSchema = z.object({
  id: z.string(),
  name: z.string(),
  stops: z.array(TripStopSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
  vehicleSettings: z.object({ mpg: z.number() }).optional(),
  // The garage vehicle this trip uses; unset or unknown means the default vehicle.
  vehicleId: z.string().optional(),
})

export type TripStopStatus = z.infer<typeof TripStopStatusSchema>
export type TripStopSourceName = z.infer<typeof TripStopSourceNameSchema>
export type ReservationStatus = z.infer<typeof ReservationStatusSchema>
export type TripStopSource = z.infer<typeof TripStopSourceSchema>
export type TripStop = z.infer<typeof TripStopSchema>
export type Trip = z.infer<typeof TripSchema>

// Only id and label are checked. z.custom hands back the original object, so every other field
// and the key order survive untouched.
const StopGuardSchema = TripStopSchema.pick({ id: true, label: true })
const PassthroughStopSchema = z.custom<TripStop>(
  (v) => StopGuardSchema.safeParse(v).success,
  'each stop must have a string id and label',
)

/** Request form of a trip: unknown top-level keys are stripped, an invalid vehicleId is dropped. */
export const TripInputSchema = TripSchema.extend({
  stops: z.array(PassthroughStopSchema),
  vehicleSettings: z.custom<Trip['vehicleSettings']>(() => true).optional(),
  vehicleId: z.custom<string>(() => true).optional(),
}).transform(({ vehicleId, ...trip }): Trip =>
  typeof vehicleId === 'string' && VEHICLE_ID_PATTERN.test(vehicleId) ? { ...trip, vehicleId } : trip,
)

const StoredTripGuardSchema = TripSchema.pick({ id: true, name: true, createdAt: true, updatedAt: true }).extend({
  stops: z.array(PassthroughStopSchema),
})

/** Read guard for rows already in the database: returns the stored object unchanged. */
export const StoredTripSchema = z.custom<Trip>((v) => StoredTripGuardSchema.safeParse(v).success, 'invalid trip')

const IdentifiedTripInputSchema = TripInputSchema.refine(
  (t) => t.id.length >= 1 && t.id.length <= MAX_ID_LENGTH,
  { path: ['id'], message: `id must be 1 to ${MAX_ID_LENGTH} characters` },
)

export const PutTripRequestSchema = z.object({
  trip: IdentifiedTripInputSchema,
  baseVersion: z.number().min(1).refine(Number.isInteger, 'baseVersion must be an integer').nullable(),
})

export const ImportTripsRequestSchema = z.object({
  trips: z.array(IdentifiedTripInputSchema).max(MAX_IMPORT_TRIPS),
})

export const PutTripSelectionRequestSchema = z.object({
  currentTripId: z.string().max(MAX_ID_LENGTH).nullable(),
})
