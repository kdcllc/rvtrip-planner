// Wire shapes for the web app, re-exported from the shared API contract.
export type {
  AdminAuditAction,
  AdminAuditEntry,
  AdminSystemStatus,
  AdminUserSummary,
  AdminUserTripsResponse,
  DeleteAdminTripRequest,
  DeleteAdminUserRequest,
  ListAdminAuditQuery,
  ListAdminAuditResponse,
  ListAdminInviteCodesResponse,
  ListAdminUsersResponse,
} from '@contract/admin'
export type {
  AdminInviteRequest,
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
  PutVehiclesResponse,
  TestEmailResponse,
  VersionedTrip,
} from '@contract/api'
export type { VehicleGarage, VehicleProfile } from '@contract/vehicle'
export {
  TEST_EMAIL_COOLDOWN_SECONDS,
  VEHICLES_MAX,
  VEHICLE_ID_PATTERN,
} from '@contract/constants'
