import './BottomSheet.css'
import { useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent } from 'react'
import type { BottomSheetProps, SheetSnap } from '../../features/trip/layoutTypes'
import { SHEET_HALF_RATIO, SHEET_SNAPS } from '../../config/layout'

/** Movement below this is a tap, not a drag (px). */
const TAP_SLOP = 6
/** Faster than this on release is a flick (px/ms). */
const FLICK_VELOCITY = 0.5
/** A pointer resting this long before release is not flicking (ms). */
const FLICK_STALE_MS = 100

type Drag = {
  id: number
  startY: number
  y: number
  t: number
  velocity: number
  moved: boolean
}

function visibleHeights(el: Element): Record<SheetSnap, number> {
  const style = getComputedStyle(el)
  const token = (name: string, fallback: number) =>
    parseFloat(style.getPropertyValue(name)) || fallback
  return {
    peek: token('--sheet-peek-height', 120),
    half: window.innerHeight * SHEET_HALF_RATIO,
    full: window.innerHeight - token('--appbar-height', 56),
  }
}

const stepSnap = (snap: SheetSnap, step: number): SheetSnap =>
  SHEET_SNAPS[Math.min(Math.max(SHEET_SNAPS.indexOf(snap) + step, 0), SHEET_SNAPS.length - 1)]

/**
 * Mobile bottom sheet, or a plain sidebar. Both variants render the same element
 * tree, so switching between them never remounts the children.
 */
export function BottomSheet({
  variant,
  snap,
  onSnapChange,
  label,
  peekContent,
  children,
}: BottomSheetProps) {
  const isSheet = variant === 'sheet'
  const collapsed = isSheet && snap === 'peek'
  const drag = useRef<Drag | null>(null)
  const suppressClick = useRef(false)
  const [dragY, setDragY] = useState<number | null>(null)

  // At peek the scroller is clipped, so it must start at the top again.
  const scrollerRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (collapsed && scrollerRef.current) scrollerRef.current.scrollTop = 0
  }, [collapsed])

  const change = (next: SheetSnap) => {
    if (next !== snap) onSnapChange(next)
  }

  const track = (current: Drag, e: PointerEvent) => {
    if (e.clientY === current.y) {
      if (e.timeStamp - current.t > FLICK_STALE_MS) current.velocity = 0
      return
    }
    current.velocity = (e.clientY - current.y) / Math.max(e.timeStamp - current.t, 1)
    current.y = e.clientY
    current.t = e.timeStamp
    current.moved ||= Math.abs(e.clientY - current.startY) >= TAP_SLOP
  }

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    suppressClick.current = false
    if (e.button > 0) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = {
      id: e.pointerId,
      startY: e.clientY,
      y: e.clientY,
      t: e.timeStamp,
      velocity: 0,
      moved: false,
    }
  }

  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    if (!current || current.id !== e.pointerId) return
    track(current, e)
    if (current.moved) setDragY(e.clientY - current.startY)
  }

  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    if (!current || current.id !== e.pointerId) return
    track(current, e)
    drag.current = null
    setDragY(null)
    if (!current.moved) return
    suppressClick.current = true
    if (Math.abs(current.velocity) > FLICK_VELOCITY) {
      change(stepSnap(snap, current.velocity < 0 ? 1 : -1))
      return
    }
    const heights = visibleHeights(e.currentTarget.parentElement!)
    const released = heights[snap] - (e.clientY - current.startY)
    change(
      SHEET_SNAPS.reduce((best, s) =>
        Math.abs(heights[s] - released) < Math.abs(heights[best] - released) ? s : best,
      ),
    )
  }

  const onPointerCancel = () => {
    drag.current = null
    setDragY(null)
  }

  const onClick = (e: MouseEvent) => {
    // A drag also ends in a click; keyboard clicks have detail 0 and always count.
    if (suppressClick.current && e.detail > 0) return
    onSnapChange(SHEET_SNAPS[(SHEET_SNAPS.indexOf(snap) + 1) % SHEET_SNAPS.length])
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const next = {
      ArrowUp: stepSnap(snap, 1),
      ArrowDown: stepSnap(snap, -1),
      Home: 'peek' as const,
      End: 'full' as const,
    }[e.key]
    if (!next) return
    e.preventDefault()
    change(next)
  }

  const dragging = isSheet && dragY !== null
  const className = [
    'bottom-sheet',
    `bottom-sheet--${variant}`,
    isSheet && `bottom-sheet--${snap}`,
    dragging && 'bottom-sheet--dragging',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <aside
      className={className}
      aria-label={label}
      style={dragging ? ({ '--sheet-drag': `${dragY}px` } as CSSProperties) : undefined}
    >
      {isSheet ? (
        <button
          type="button"
          className="bottom-sheet__handle"
          aria-label={`Resize ${label} panel`}
          aria-expanded={!collapsed}
          onClick={onClick}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
        >
          <span className="bottom-sheet__grip" aria-hidden="true" />
        </button>
      ) : null}
      <div className="bottom-sheet__scroll" ref={scrollerRef}>
        <div className="bottom-sheet__peek">{peekContent}</div>
        <div className="bottom-sheet__body" inert={collapsed} aria-hidden={collapsed || undefined}>
          {children}
        </div>
      </div>
    </aside>
  )
}
