import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { OverflowMenu } from './OverflowMenu'

const setup = () => {
  const handlers = { a: vi.fn(), b: vi.fn(), c: vi.fn() }
  render(
    <>
      <p>outside</p>
      <OverflowMenu
        label="More actions"
        items={[
          { id: 'a', label: 'Alpha', icon: 'file', onSelect: handlers.a },
          { id: 'b', label: 'Beta', onSelect: handlers.b, disabled: true },
          { id: 'c', label: 'Gamma', onSelect: handlers.c, danger: true },
        ]}
      />
    </>,
  )
  return { handlers, trigger: screen.getByRole('button', { name: 'More actions' }) }
}
const item = (name: string) => screen.getByRole('menuitem', { name })
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key })

describe('OverflowMenu', () => {
  it('opens on click, wires ARIA and focuses the first item', () => {
    const { trigger } = setup()
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(trigger.getAttribute('aria-controls')).toBe(screen.getByRole('menu').id)
    expect(item('Alpha')).toHaveFocus()
    expect(item('Gamma')).toHaveClass('danger')
  })

  it('opens on ArrowDown and moves with arrows, Home and End, skipping disabled items', () => {
    const { trigger } = setup()
    trigger.focus()
    press('ArrowDown')
    expect(item('Alpha')).toHaveFocus()
    press('ArrowDown')
    expect(item('Gamma')).toHaveFocus()
    press('ArrowDown')
    expect(item('Alpha')).toHaveFocus()
    press('ArrowUp')
    expect(item('Gamma')).toHaveFocus()
    press('Home')
    expect(item('Alpha')).toHaveFocus()
    press('End')
    expect(item('Gamma')).toHaveFocus()
  })

  it.each(['Escape', 'Tab'])('closes on %s and returns focus to the trigger', (key) => {
    const { trigger } = setup()
    fireEvent.click(trigger)
    press(key)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it('closes on an outside click', () => {
    const { trigger } = setup()
    fireEvent.click(trigger)
    fireEvent.mouseDown(screen.getByText('outside'))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('ignores disabled items and runs enabled ones', () => {
    const { trigger, handlers } = setup()
    fireEvent.click(trigger)
    expect(item('Beta')).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(item('Beta'))
    expect(handlers.b).not.toHaveBeenCalled()
    expect(screen.getByRole('menu')).toBeTruthy()
    fireEvent.click(item('Alpha'))
    expect(handlers.a).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()
  })
})
