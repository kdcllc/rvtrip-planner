// Auth API body shapes come from api/src/contract/api.ts (type-only re-exports).

export type {
  ApiUser as AuthUser,
  /** Body of every API error response. */
  ApiError as ApiErrorBody,
  PingResponse,
  RegisterRequest,
  RegisterResponse,
  LoginRequest,
  LoginResponse,
  LogoutResponse,
  MeResponse,
  ForgotPasswordRequest,
  ForgotPasswordResponse,
  ResetPasswordRequest,
  ResetPasswordResponse,
} from '@contract/api'

/** Discriminated outcome of every API call. */
export type ApiResult<T> =
  | { kind: 'success'; status: number; data: T }
  | { kind: 'auth-failure'; status: number; error: string; code?: string }
  | { kind: 'validation-failure'; status: number; error: string; code?: string }
  | { kind: 'database-waking'; status: 503; retryAfterSeconds?: number }
  | { kind: 'error'; status: number; error: string; code?: string }
