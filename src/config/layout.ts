/** Layout constants shared by the responsive shell. Keep MEDIA in step with BREAKPOINTS. */
export const BREAKPOINTS = { mobileMax: 768, desktopMin: 1024 } as const

export const MEDIA = {
  mobile: '(max-width: 768px)',
  // Bottom sheet: narrow screens, except short landscape (height <= 500px), where a sheet would
  // cover the map, so they get a side panel. The comma means "or".
  sheet: '(max-width: 768px) and (orientation: portrait), (max-width: 768px) and (min-height: 501px)',
  desktop: '(min-width: 1024px)',
  reducedMotion: '(prefers-reduced-motion: reduce)',
} as const

/** Share of the viewport height the half-snapped sheet shows. Keep BottomSheet.css in step. */
export const SHEET_HALF_RATIO = 0.6

export const SHEET_SNAPS = ['peek', 'half', 'full'] as const

export type SheetSnap = (typeof SHEET_SNAPS)[number]
