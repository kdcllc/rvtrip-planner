import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isAdminEmail } from './adminEmails'

beforeEach(() => {
  process.env.ADMIN_EMAILS = 'Boss@Example.com; other@example.com'
})
afterEach(() => {
  delete process.env.ADMIN_EMAILS
})

describe('isAdminEmail', () => {
  it('matches case-insensitively', () => {
    expect(isAdminEmail('BOSS@example.COM')).toBe(true)
    expect(isAdminEmail('other@example.com')).toBe(true)
  })
  it('rejects non-admins and everyone when unset', () => {
    expect(isAdminEmail('x@example.com')).toBe(false)
    delete process.env.ADMIN_EMAILS
    expect(isAdminEmail('boss@example.com')).toBe(false)
  })
})
