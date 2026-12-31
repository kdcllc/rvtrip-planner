import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useMediaQuery } from './useMediaQuery'

const QUERY = '(max-width: 768px)'

/** A MediaQueryList fake whose `matches` can be flipped, notifying change listeners. */
const stubMatchMedia = (initial: boolean) => {
  let matches = initial
  const listeners = new Set<() => void>()
  const list = {
    get matches() {
      return matches
    },
    addEventListener: vi.fn((_type: string, listener: () => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_type: string, listener: () => void) => listeners.delete(listener)),
  }
  const matchMedia = vi.fn(() => list)
  vi.stubGlobal('matchMedia', matchMedia)
  return {
    list,
    listeners,
    matchMedia,
    change: (next: boolean) => {
      matches = next
      listeners.forEach((listener) => listener())
    },
  }
}

describe('useMediaQuery', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([true, false])('returns the initial match state (%s) of the given query', (initial) => {
    const media = stubMatchMedia(initial)

    const { result } = renderHook(() => useMediaQuery(QUERY))

    expect(result.current).toBe(initial)
    expect(media.matchMedia).toHaveBeenCalledWith(QUERY)
  })

  it('updates when the media query fires change', () => {
    const media = stubMatchMedia(false)
    const { result } = renderHook(() => useMediaQuery(QUERY))

    act(() => media.change(true))
    expect(result.current).toBe(true)

    act(() => media.change(false))
    expect(result.current).toBe(false)
  })

  it('returns false when matchMedia is missing', () => {
    vi.stubGlobal('matchMedia', undefined)

    const { result } = renderHook(() => useMediaQuery(QUERY))

    expect(result.current).toBe(false)
  })

  it('removes its change listener on unmount', () => {
    const media = stubMatchMedia(true)
    const { unmount } = renderHook(() => useMediaQuery(QUERY))
    expect(media.listeners.size).toBe(1)
    const [listener] = media.listeners

    unmount()

    expect(media.list.removeEventListener).toHaveBeenCalledWith('change', listener)
    expect(media.listeners.size).toBe(0)
  })
})
