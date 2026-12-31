/** Prop contracts for the responsive planner layout. Types only. */
import type { ReactNode } from 'react'
import type { IconName } from '../../components/common/Icon'
import type { SheetSnap } from '../../config/layout'

export type { SheetSnap }

export interface BottomSheetProps {
  variant: 'sheet' | 'sidebar'
  snap: SheetSnap
  onSnapChange(snap: SheetSnap): void
  label: string
  peekContent?: ReactNode
  children: ReactNode
}

export interface OverflowMenuItem {
  id: string
  label: string
  icon?: IconName
  onSelect(): void
  disabled?: boolean
  danger?: boolean
}

export interface OverflowMenuProps {
  label: string
  items: OverflowMenuItem[]
}

export interface ItineraryLeg {
  distanceText?: string
  durationText?: string
}

export interface TripMapLayoutProps {
  padding?: { top: number; right: number; bottom: number; left: number }
}
