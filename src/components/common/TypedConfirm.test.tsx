import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { TypedConfirm } from './TypedConfirm'

const setup = (props: { caseInsensitive?: boolean; busy?: boolean } = {}) => {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  render(
    <TypedConfirm
      prompt="Delete it?"
      expected="Abc"
      confirmLabel="Delete"
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...props}
    />
  )
  return {
    onConfirm,
    onCancel,
    input: screen.getByLabelText('Type Abc to confirm'),
    button: screen.getByRole('button', { name: 'Delete' }),
  }
}

describe('TypedConfirm', () => {
  it('focuses the input and gates confirm on an exact trimmed match', async () => {
    const { input, button, onConfirm } = setup()
    expect(screen.getByRole('group', { name: 'Delete it?' })).toBeInTheDocument()
    expect(input).toHaveFocus()
    await userEvent.type(input, 'abc{Enter}')
    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(onConfirm).not.toHaveBeenCalled()
    await userEvent.clear(input)
    await userEvent.type(input, ' Abc ')
    expect(button).toHaveAttribute('aria-disabled', 'false')
    await userEvent.click(button)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('ignores case only when asked', async () => {
    const { input, onConfirm } = setup({ caseInsensitive: true })
    await userEvent.type(input, 'aBC{Enter}')
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('does not confirm while busy', async () => {
    const { input, onConfirm } = setup({ busy: true })
    await userEvent.type(input, 'Abc{Enter}')
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('cancels on Escape and on Cancel', async () => {
    const { onCancel } = setup()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(2)
  })
})
