import { describe, expect, it } from 'vitest'
import { formatDuration } from './distance'

describe('formatDuration', () => {
  it.each([
    [2700, '45 min'],
    [9600, '2 h 40 min'],
    [10800, '3 h'],
    [3569, '59 min'],
    [3570, '1 h'],
    [0, '0 min'],
    [90000, '25 h'],
  ])('formats %d seconds as %s', (seconds, text) => {
    expect(formatDuration(seconds)).toBe(text)
  })

  it.each([undefined, Number.NaN, -1])('returns an empty string for %s', (seconds) => {
    expect(formatDuration(seconds)).toBe('')
  })

  it('keeps the compact format for provider duration strings', () => {
    expect(formatDuration('9600s')).toBe('2h 40m')
  })
})
