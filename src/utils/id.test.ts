import { afterEach, describe, expect, it, vi } from 'vitest'
import { createId } from './id'

const realCrypto = globalThis.crypto

describe('createId', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns crypto.randomUUID when available', () => {
    const uuid = '123e4567-e89b-42d3-a456-426614174000'
    vi.stubGlobal('crypto', { randomUUID: () => uuid })

    expect(createId()).toBe(uuid)
  })

  it('falls back to crypto.getRandomValues without randomUUID', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => realCrypto.getRandomValues(bytes),
    })

    const first = createId()
    const second = createId()

    expect(first).toMatch(/^stop-[0-9a-f]{32}$/)
    expect(second).toMatch(/^stop-[0-9a-f]{32}$/)
    expect(first).not.toBe(second)
  })

  it('throws when no secure random source exists', () => {
    vi.stubGlobal('crypto', undefined)

    expect(() => createId()).toThrow('Web Crypto API is unavailable')
  })
})
