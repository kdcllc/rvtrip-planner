import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getAdminEmails, getEiaApiKey, getRidbApiKey, SETTING_NAMES } from './config'

describe('getAdminEmails', () => {
  const saved = { ...process.env }
  beforeEach(() => {
    delete process.env.ADMIN_EMAILS
  })
  afterEach(() => {
    process.env = { ...saved }
  })

  it('returns [] when unset', () => {
    expect(getAdminEmails()).toEqual([])
  })

  it('normalises a single value', () => {
    process.env.ADMIN_EMAILS = ' Travel@KingDavidConsulting.com ,'
    expect(getAdminEmails()).toEqual(['travel@kingdavidconsulting.com'])
  })

  it('splits lists on comma and semicolon, dropping empties', () => {
    process.env.ADMIN_EMAILS = 'A@x.com; b@X.com ,, ;C@x.com'
    expect(getAdminEmails()).toEqual(['a@x.com', 'b@x.com', 'c@x.com'])
  })

  it('does not list ADMIN_EMAILS among the required settings', () => {
    expect(SETTING_NAMES as readonly string[]).not.toContain('ADMIN_EMAILS')
  })
})

describe('SETTING_NAMES', () => {
  it('requires exactly the five provisioned settings (no shared invite code)', () => {
    expect([...SETTING_NAMES]).toEqual([
      'SQL_CONNECTION_STRING',
      'SESSION_SECRET',
      'ACS_CONNECTION_STRING',
      'ACS_SENDER_ADDRESS',
      'APP_BASE_URL',
    ])
  })
})

describe('getEiaApiKey', () => {
  const saved = { ...process.env }
  beforeEach(() => {
    delete process.env.EIA_API_KEY
  })
  afterEach(() => {
    process.env = { ...saved }
  })

  it('returns null when unset', () => {
    expect(getEiaApiKey()).toBeNull()
  })

  it('returns null when blank', () => {
    process.env.EIA_API_KEY = '   '
    expect(getEiaApiKey()).toBeNull()
  })

  it('returns the trimmed key', () => {
    process.env.EIA_API_KEY = ' key '
    expect(getEiaApiKey()).toBe('key')
  })

  it('does not list EIA_API_KEY among the required settings', () => {
    expect(SETTING_NAMES as readonly string[]).not.toContain('EIA_API_KEY')
  })
})

describe('getRidbApiKey', () => {
  const saved = { ...process.env }
  beforeEach(() => {
    delete process.env.RIDB_API_KEY
  })
  afterEach(() => {
    process.env = { ...saved }
  })

  it.each([undefined, '', '   '])('returns null for %j', (value) => {
    if (value !== undefined) process.env.RIDB_API_KEY = value
    expect(getRidbApiKey()).toBeNull()
  })

  it('returns the trimmed key', () => {
    process.env.RIDB_API_KEY = ' key '
    expect(getRidbApiKey()).toBe('key')
  })

  it('does not list RIDB_API_KEY among the required settings', () => {
    expect(SETTING_NAMES as readonly string[]).not.toContain('RIDB_API_KEY')
  })
})
