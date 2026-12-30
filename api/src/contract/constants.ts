// Limits shared by the API and the web app. Dependency-free: the web domain may load it at runtime.

/** Minimum seconds between test emails per admin (429 RATE_LIMITED inside the window). */
export const TEST_EMAIL_COOLDOWN_SECONDS = 60

export const VEHICLES_MAX = 10
export const VEHICLE_ID_MAX_LENGTH = 64
export const VEHICLE_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/
export const VEHICLES_BODY_MAX_BYTES = 16384
export const VEHICLE_NAME_MAX_LENGTH = 80
export const MPG_MIN = 5
export const MPG_MAX = 100
export const TANK_GALLONS_MIN = 1
export const TANK_GALLONS_MAX = 300
export const FUEL_PRICE_MAX_RANGE_DAYS = 400

export const MAX_ID_LENGTH = 128
export const MAX_IMPORT_TRIPS = 200
