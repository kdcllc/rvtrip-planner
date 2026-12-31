import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { Trip, TripsState } from '../../domain/trip/types'
import { useTripActions } from './useTripActions'

const trip = (id: string) => ({ id, name: id, stops: [], updatedAt: 'old' }) as unknown as Trip

type ImportResult =
  | { ok: true; added: Trip[]; skippedCount: number }
  | { ok: false; error: string }

const setup = (result: ImportResult = { ok: true, added: [], skippedCount: 0 }) => {
  const spies = {
    recordTripDelete: vi.fn(),
    importIntoAccount: vi.fn(async () => result),
    resetFocus: vi.fn(),
    resetWeather: vi.fn(),
    setImportError: vi.fn(),
    setImportStatus: vi.fn(),
  }
  const view = renderHook(() => {
    const [state, setTripsState] = useState<TripsState>({
      trips: [trip('t1'), trip('t2')],
      currentTripId: 't1',
    })
    return { state, ...useTripActions({ setTripsState, ...spies }) }
  })
  const state = () => view.result.current.state
  return { ...view, ...spies, state, ids: () => state().trips.map((t) => t.id) }
}

const expectBothReset = (view: ReturnType<typeof setup>) => {
  expect(view.resetWeather).toHaveBeenCalledTimes(1)
  expect(view.resetFocus).toHaveBeenCalledTimes(1)
}

describe('useTripActions', () => {
  it('selects a trip and resets weather and focus', () => {
    const view = setup()
    act(() => view.result.current.handleSelectTrip('t2'))
    expect(view.state().currentTripId).toBe('t2')
    expectBothReset(view)
  })

  it('creates a trip, makes it current and resets weather and focus', () => {
    const view = setup()
    act(() => view.result.current.handleCreateTrip('Alaska'))
    const created = view.state().trips[2]
    expect(created.name).toBe('Alaska')
    expect(view.state().currentTripId).toBe(created.id)
    expectBothReset(view)
  })

  it('renames only the targeted trip', () => {
    const view = setup()
    act(() => view.result.current.handleRenameTrip('t2', 'Coast'))
    expect(view.state().trips.map((t) => t.name)).toEqual(['t1', 'Coast'])
  })

  it('deletes the current trip after confirmation and resets weather and focus', () => {
    const view = setup()
    act(() => view.result.current.handleRequestDeleteTrip('t1'))
    expect(view.ids()).toEqual(['t1', 't2'])
    act(() => view.result.current.handleConfirmDeleteTrip())
    expect(view.ids()).toEqual(['t2'])
    expect(view.state().currentTripId).toBe('t2')
    expect(view.result.current.pendingDeleteTripId).toBeNull()
    expect(view.recordTripDelete).toHaveBeenCalledWith('t1')
    expectBothReset(view)
  })

  it('keeps every trip when the delete is cancelled', () => {
    const view = setup()
    act(() => view.result.current.handleRequestDeleteTrip('t1'))
    act(() => view.result.current.handleCancelDeleteTrip())
    act(() => view.result.current.handleConfirmDeleteTrip())
    expect(view.ids()).toEqual(['t1', 't2'])
    expect(view.recordTripDelete).not.toHaveBeenCalled()
  })

  it('merges imported trips without duplicates and resets weather and focus', async () => {
    const view = setup({ ok: true, added: [trip('t3'), trip('t2')], skippedCount: 1 })
    await act(() => view.result.current.handleImportTrips([]))
    expect(view.ids()).toEqual(['t1', 't2', 't3'])
    expect(view.state().currentTripId).toBe('t3')
    expect(view.setImportStatus).toHaveBeenCalledWith(
      'Imported 2 trips. 1 already in your account was skipped.',
    )
    expectBothReset(view)
  })

  it('returns the import failure and leaves trips untouched', async () => {
    const view = setup({ ok: false, error: 'offline' })
    let outcome: unknown
    await act(async () => {
      outcome = await view.result.current.handleImportTrips([])
    })
    expect(outcome).toEqual({ ok: false, error: 'offline' })
    expect(view.ids()).toEqual(['t1', 't2'])
    expect(view.resetFocus).not.toHaveBeenCalled()
  })

  it('marks imported trips saved only after queueing the state update', async () => {
    const order: string[] = []
    const markSaved = vi.fn(() => void order.push('refs'))
    const { result } = renderHook(() =>
      useTripActions({
        setTripsState: () => void order.push('state'),
        recordTripDelete: vi.fn(),
        importIntoAccount: async () => ({
          ok: true as const,
          added: [trip('t3')],
          skippedCount: 0,
          markSaved,
        }),
        resetFocus: vi.fn(),
        resetWeather: vi.fn(),
        setImportError: vi.fn(),
        setImportStatus: vi.fn(),
      }),
    )
    await act(() => result.current.handleImportTrips([]))
    expect(order).toEqual(['state', 'refs'])
  })
})
