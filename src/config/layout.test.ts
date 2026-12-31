import { describe, expect, it } from 'vitest'
import { BREAKPOINTS, MEDIA, SHEET_SNAPS } from './layout'

describe('layout config', () => {
  it('exposes the breakpoints and sheet snaps', () => {
    expect(BREAKPOINTS).toEqual({ mobileMax: 768, desktopMin: 1024 })
    expect(SHEET_SNAPS).toEqual(['peek', 'half', 'full'])
    expect(MEDIA.reducedMotion).toBe('(prefers-reduced-motion: reduce)')
  })

  it('keeps each media query in step with its breakpoint', () => {
    expect(MEDIA.mobile).toBe(`(max-width: ${BREAKPOINTS.mobileMax}px)`)
    expect(MEDIA.desktop).toBe(`(min-width: ${BREAKPOINTS.desktopMin}px)`)
  })
})
