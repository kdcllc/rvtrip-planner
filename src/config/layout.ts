/** Layout constants shared by the responsive shell. Keep MEDIA in step with BREAKPOINTS. */
export const BREAKPOINTS = { mobileMax: 768, desktopMin: 1024 } as const

export const MEDIA = {
  mobile: '(max-width: 768px)',
  desktop: '(min-width: 1024px)',
  reducedMotion: '(prefers-reduced-motion: reduce)',
} as const

export const SHEET_SNAPS = ['peek', 'half', 'full'] as const

export type SheetSnap = (typeof SHEET_SNAPS)[number]
