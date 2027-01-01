import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useStopFocus } from './useStopFocus'

const setup = () => {
  const { result } = renderHook(() => useStopFocus(null, []))
  const form = { openAddDrawer: vi.fn(), closeCampgrounds: vi.fn() }
  result.current.tripFormRef.current = form
  return { result, form }
}

describe('useStopFocus and the campgrounds panel', () => {
  it('closes the panel on a stop double-click', () => {
    const { result, form } = setup()
    act(() => result.current.handleStopDoubleClick('a'))
    expect(form.closeCampgrounds).toHaveBeenCalledTimes(1)
  })

  it('closes the panel before opening the add drawer', () => {
    const { result, form } = setup()
    act(() => result.current.handleAddStop())
    expect(form.closeCampgrounds.mock.invocationCallOrder[0]).toBeLessThan(
      form.openAddDrawer.mock.invocationCallOrder[0],
    )
  })
})
