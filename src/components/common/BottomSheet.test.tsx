import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BottomSheet } from './BottomSheet'
import { MEDIA } from '../../config/layout'
import type { BottomSheetProps, SheetSnap } from '../../features/trip/layoutTypes'

afterEach(cleanup)

function Harness({
  initial = 'peek',
  variant = 'sheet',
}: {
  initial?: SheetSnap
  variant?: BottomSheetProps['variant']
}) {
  const [snap, setSnap] = useState<SheetSnap>(initial)
  return (
    <BottomSheet
      variant={variant}
      snap={snap}
      onSnapChange={setSnap}
      label="Trip"
      peekContent={<p>Summary</p>}
    >
      <input aria-label="Note" />
    </BottomSheet>
  )
}

const handle = () => screen.getByRole('button', { name: 'Resize Trip panel' })
const snapClass = () => screen.getByRole('complementary', { name: 'Trip' }).className
const expectSnap = (snap: SheetSnap) => {
  expect(snapClass()).toContain(`bottom-sheet--${snap}`)
  expect(handle().getAttribute('aria-expanded')).toBe(String(snap !== 'peek'))
}

type PointerType = 'pointerDown' | 'pointerMove' | 'pointerUp'
const pointer = (type: PointerType, clientY: number, time: number) => {
  const event = createEvent[type](handle(), { pointerId: 1, button: 0, clientY })
  Object.defineProperty(event, 'timeStamp', { value: time })
  fireEvent(handle(), event)
}

/** Drag from y=600 to `to`, taking `ms`, then the click the browser sends after it. */
const drag = (to: number, ms: number) => {
  pointer('pointerDown', 600, 1000)
  pointer('pointerMove', to, 1000 + ms)
  pointer('pointerUp', to, 1000 + ms)
  fireEvent.click(handle(), { detail: 1 })
}

describe('BottomSheet sheet variant', () => {
  it('cycles peek, half, full on click, Enter and Space', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    expectSnap('peek')
    await user.click(handle())
    expectSnap('half')
    await user.keyboard('{Enter}')
    expectSnap('full')
    await user.keyboard(' ')
    expectSnap('peek')
  })

  it('steps with arrows and jumps with Home and End', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    handle().focus()
    await user.keyboard('{ArrowDown}')
    expectSnap('peek')
    await user.keyboard('{ArrowUp}')
    expectSnap('half')
    await user.keyboard('{ArrowUp}{ArrowUp}')
    expectSnap('full')
    await user.keyboard('{ArrowDown}')
    expectSnap('half')
    await user.keyboard('{Home}')
    expectSnap('peek')
    await user.keyboard('{End}')
    expectSnap('full')
  })

  it('hides the body from the accessibility tree only at peek', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    expect(screen.getByText('Summary')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Note' })).toBeNull()
    expect(screen.getByLabelText('Note').closest('[inert]')).not.toBeNull()
    await user.click(handle())
    expect(screen.getByRole('textbox', { name: 'Note' }).closest('[inert]')).toBeNull()
  })

  it('scrolls peek content and body together at half, from the top again at peek', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(handle())
    const body = screen.getByRole('textbox', { name: 'Note' }).parentElement!
    expect(body.closest('[inert], [aria-hidden]')).toBeNull()
    const scroller = body.parentElement!
    expect(scroller.className).toBe('bottom-sheet__scroll')
    expect(screen.getByText('Summary').parentElement!.parentElement).toBe(scroller)
    scroller.scrollTop = 50
    await user.keyboard('{Home}')
    expect(scroller.scrollTop).toBe(0)
  })

  // jsdom window.innerHeight is 768: visible heights are 120 / 461 / 712.
  it('snaps to the nearest snap after a slow drag, ignoring the trailing click', () => {
    render(<Harness />)
    drag(100, 2000) // 120 + 500 = 620, nearest is full
    expectSnap('full')
    drag(900, 2000) // 712 - 300 = 412, nearest is half
    expectSnap('half')
  })

  it('measures half as 60% of the viewport', () => {
    render(<Harness initial="full" />)
    drag(742, 2000) // 712 - 142 = 570: nearer 461 (60%) than 712; at 50% (384) it stays full
    expectSnap('half')
  })

  it('moves one snap in the direction of a flick', () => {
    render(<Harness />)
    drag(560, 40) // 1 px/ms up
    expectSnap('half')
    drag(640, 40)
    expectSnap('peek')
  })

  it('treats movement under 6px as a tap', () => {
    render(<Harness />)
    drag(597, 500)
    expectSnap('half')
  })

  it('follows the pointer while dragging', () => {
    render(<Harness />)
    pointer('pointerDown', 600, 1000)
    pointer('pointerMove', 500, 1500)
    const sheet = screen.getByRole('complementary', { name: 'Trip' })
    expect(sheet.style.getPropertyValue('--sheet-drag')).toBe('-100px')
    fireEvent.pointerCancel(handle(), { pointerId: 1 })
    expect(sheet.style.getPropertyValue('--sheet-drag')).toBe('')
    expectSnap('peek')
  })
})

describe('MEDIA.sheet', () => {
  it('matches narrow screens except short landscape', () => {
    expect(MEDIA.sheet).toBe(
      '(max-width: 768px) and (orientation: portrait), (max-width: 768px) and (min-height: 501px)',
    )
  })
})

describe('BottomSheet sidebar variant', () => {
  it('shows peek content and children without a handle, ignoring snap', () => {
    render(<Harness variant="sidebar" />)
    expect(screen.getByRole('complementary', { name: 'Trip' }).tagName).toBe('ASIDE')
    expect(screen.getByText('Summary')).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Note' })).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('keeps child state when the variant changes', () => {
    const onSnapChange = vi.fn()
    const view = (variant: BottomSheetProps['variant']) => (
      <BottomSheet variant={variant} snap="half" onSnapChange={onSnapChange} label="Trip">
        <input aria-label="Note" defaultValue="" />
      </BottomSheet>
    )
    const { rerender } = render(view('sidebar'))
    const input = screen.getByLabelText('Note') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'kept' } })
    for (const variant of ['sheet', 'sidebar'] as const) {
      rerender(view(variant))
      expect(screen.getByLabelText('Note')).toBe(input)
      expect(input.value).toBe('kept')
    }
  })
})
