// Wire shapes for the web app, re-exported from the shared API contract.
export type {
  AdminInviteRequest,
  ApiError,
  CreateAdminInvite,
  CreateInviteRequest,
  CreateInviteResponse,
  DeleteTripResponse,
  GetFuelPricesResponse,
  GetTripsResponse,
  GetVehiclesResponse,
  ImportTripsRequest,
  ImportTripsResponse,
  InviteActionResponse,
  InviteRequestStatus,
  InviteSentResponse,
  ListInviteRequestsResponse,
  PutTripRequest,
  PutTripResponse,
  PutTripSelectionRequest,
  PutTripSelectionResponse,
  PutVehiclesRequest,
  PutVehiclesResponse,
  TestEmailResponse,
  VersionedTrip,
} from '@contract/api'
export type { VehicleGarage, VehicleProfile } from '@contract/vehicle'
export {
  TEST_EMAIL_COOLDOWN_SECONDS,
  VEHICLES_BODY_MAX_BYTES,
  VEHICLES_MAX,
  VEHICLE_ID_MAX_LENGTH,
  VEHICLE_ID_PATTERN,
} from '@contract/constants'
