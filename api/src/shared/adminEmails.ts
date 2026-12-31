// Admin identity (ADMIN_EMAILS). Kept apart from admin.ts so session.ts can use it without a cycle.
import { getAdminEmails } from './config'

/** Case-insensitive membership test against ADMIN_EMAILS. */
export function isAdminEmail(email: string): boolean {
  return getAdminEmails().includes(email.trim().toLowerCase())
}
