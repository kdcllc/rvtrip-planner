import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { describe, expect, it } from 'vitest'
import { useFocusTrap } from './useFocusTrap'

const Trap = ({ active }: { active: boolean }) => {
  const ref = useRef<HTMLDivElement>(null)
  useFocusTrap(ref, active)
  return (
    <>
      <button type="button">opener</button>
      {active && (
        <div ref={ref}>
          <button type="button" disabled>
            disabled-first
          </button>
          <button type="button">first</button>
          <input aria-label="middle" />
          <button type="button">last</button>
          <button type="button" tabIndex={-1}>
            skipped
          </button>
        </div>
      )}
      <button type="button">outside</button>
    </>
  )
}

const button = (name: string) => screen.getByRole('button', { name })

describe('useFocusTrap', () => {
  it('wraps Tab and Shift+Tab between the first and last enabled elements', async () => {
    const user = userEvent.setup()
    render(<Trap active />)
    button('last').focus()
    await user.tab()
    expect(button('first')).toHaveFocus()
    await user.tab({ shift: true })
    expect(button('last')).toHaveFocus()
  })

  it('restores focus to the previously focused element on deactivate', () => {
    const { rerender } = render(<Trap active={false} />)
    button('opener').focus()
    rerender(<Trap active />)
    button('first').focus()
    rerender(<Trap active={false} />)
    expect(button('opener')).toHaveFocus()
  })
})
