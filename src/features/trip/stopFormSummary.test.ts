import { describe, expect, it } from 'vitest'
import {
  NOTE_WARN_THRESHOLD,
  hasActualCosts,
  hasStayData,
  hasText,
  staySummary,
} from './stopFormSummary'

describe('hasText', () => {
  it('is false for undefined, empty and whitespace-only values', () => {
    expect([hasText(undefined), hasText(''), hasText('  \n ')]).toEqual([false, false, false])
  })

  it('is true when any non-space character is present', () => {
    expect(hasText('  a ')).toBe(true)
  })
})

describe('NOTE_WARN_THRESHOLD', () => {
  it('warns about notes at 50 characters', () => {
    expect(NOTE_WARN_THRESHOLD).toBe(50)
  })
})

describe('staySummary', () => {
  it('is empty for an empty stay', () => {
    expect(staySummary({})).toBe('')
  })

  it('formats whole and fractional nightly costs', () => {
    expect(staySummary({ nightlyCost: '45' })).toBe('$45/night')
    expect(staySummary({ nightlyCost: '45.5' })).toBe('$45.50/night')
  })

  it('ignores a non-numeric nightly cost', () => {
    expect(staySummary({ nightlyCost: 'free' })).toBe('')
  })

  it('joins reserved and nightly cost and omits the source fallback', () => {
    expect(
      staySummary({ reservationStatus: 'reserved', nightlyCost: '30', sourceName: 'Other' }),
    ).toBe('Reserved · $30/night')
  })

  it('falls back to the source name, then the site type', () => {
    expect(staySummary({ sourceName: 'Other', sourceSiteType: 'RV Park' })).toBe('Other')
    expect(staySummary({ reservationStatus: 'unreserved', sourceSiteType: 'RV Park' })).toBe(
      'RV Park',
    )
  })
})

describe('hasStayData', () => {
  it('is false for an empty or blank stay', () => {
    expect(hasStayData({})).toBe(false)
    expect(
      hasStayData({ sourceUrl: ' ', siteNumber: '  ', reservationStatus: 'unreserved' }),
    ).toBe(false)
  })

  it.each([
    { sourceName: 'Other' },
    { sourceUrl: 'https://example.com' },
    { sourceSiteType: 'RV Park' },
    { nightlyCost: '10' },
    { confirmationNumber: 'ABC' },
    { siteNumber: '12' },
    { contactPhone: '555' },
    { reservationStatus: 'reserved' },
  ])('is true for a partial stay with only %o', (values) => {
    expect(hasStayData(values)).toBe(true)
  })
})

describe('hasActualCosts', () => {
  it('is false for empty or blank costs', () => {
    expect(hasActualCosts({})).toBe(false)
    expect(hasActualCosts({ actualGasCost: ' ', nightlyCost: '20' })).toBe(false)
  })

  it.each([{ actualGasCost: '1' }, { actualFoodCost: '2' }, { actualMiscCost: '3' }])(
    'is true with only %o',
    (values) => {
      expect(hasActualCosts(values)).toBe(true)
    },
  )
})
