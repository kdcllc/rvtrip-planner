import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Trip, TripStop } from '../../domain/trip/types'
import { useStopFocus } from './useStopFocus'

const STOPS = [
  { id: 'a', startDate: '2026-06-01', endDate: '2026-06-03' },
  { id: 'b', startDate: '2026-06-03', endDate: '2026-06-05' },
] as TripStop[]
const TRIP = { id: 't1', name: 'T', stops: STOPS } as Trip

const setup = () => renderHook(() => useStopFocus(TRIP, STOPS))

afterEach(() => {
  vi.useRealTimers()
})

describe('useStopFocus', () => {
  it('toggles a stop in and out of the selection', () => {
    const { result } = setup()
    act(() => result.current.toggleStopSelection('a'))
    expect([...result.current.selectedStopIds]).toEqual(['a'])
    act(() => result.current.toggleStopSelection('a'))
    expect([...result.current.selectedStopIds]).toEqual([])
  })

  it('selects all stops and clears the selection', () => {
    const { result } = setup()
    act(() => result.current.selectAllStops())
    expect([...result.current.selectedStopIds]).toEqual(['a', 'b'])
    act(() => result.current.clearStopSelection())
    expect(result.current.selectedStopIds.size).toBe(0)
  })

  it('auto-focuses the stop relevant to today', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 5, 4, 12))
    const { result } = setup()
    expect(result.current.preferredStopId).toBe('b')
    expect(result.current.currentStopId).toBe('b')
  })

  it('handleSelectStop focuses the stop, drops the preview and bumps the map nonce', () => {
    const { result } = setup()
    act(() => result.current.setPreviewStopId('b'))
    act(() => result.current.handleSelectStop('a'))
    act(() => result.current.handleSelectStop('a'))
    expect(result.current.currentStopId).toBe('a')
    expect(result.current.previewStopId).toBeNull()
    expect(result.current.mapFocusRequest).toEqual({ stopId: 'a', nonce: 2 })
  })

  it('reset clears the selection and lets focus return to the preferred stop', () => {
    const { result } = setup()
    const preferred = result.current.preferredStopId
    const other = preferred === 'a' ? 'b' : 'a'
    act(() => {
      result.current.selectAllStops()
      result.current.handleStopHover(other)
      result.current.setPreviewStopId(other)
    })
    expect(result.current.selectedStopIds.size).toBe(2)
    expect(result.current.currentStopId).toBe(other)
    act(() => result.current.reset())
    expect(result.current.selectedStopIds.size).toBe(0)
    expect(result.current.currentStopId).toBe(preferred)
    expect(result.current.previewStopId).toBe(other)
  })

  it('reset clears selection and current stop without a trip, keeping the preview', () => {
    const none: TripStop[] = []
    const { result } = renderHook(() => useStopFocus(null, none))
    act(() => {
      result.current.toggleStopSelection('a')
      result.current.setPreviewStopId('a')
    })
    expect(result.current.selectedStopIds.size).toBe(1)
    act(() => result.current.reset())
    expect(result.current.selectedStopIds.size).toBe(0)
    expect(result.current.currentStopId).toBeNull()
    expect(result.current.previewStopId).toBe('a')
    expect(result.current.stopDateSignature).toBe('')
  })

  it('handleAddStop opens the add drawer at once, without scrolling the page', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const openAddDrawer = vi.fn()
    const { result } = setup()
    result.current.tripFormRef.current = { openAddDrawer }
    act(() => result.current.handleAddStop())
    expect(openAddDrawer).toHaveBeenCalledTimes(1)
    expect(scrollTo).not.toHaveBeenCalled()
    scrollTo.mockRestore()
  })

  it('handleStopDoubleClick focuses the stop and scrolls its row into view', () => {
    vi.useFakeTimers()
    const row = document.createElement('div')
    row.className = 'stop-item'
    row.dataset.stopId = 'b'
    row.scrollIntoView = vi.fn()
    document.body.appendChild(row)
    const { result } = setup()
    act(() => result.current.handleStopDoubleClick('b'))
    act(() => vi.runOnlyPendingTimers())
    expect(result.current.currentStopId).toBe('b')
    expect(row.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'nearest' })
    row.remove()
  })
})
