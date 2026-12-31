import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { STOP_NOTE_MAX_LENGTH } from '../../domain/trip/stopFields'
import type { TripStop } from '../../domain/trip/types'
import { useStopDrawer } from './useStopDrawer'

vi.mock('../../services/geocoding/geocodingService', () => ({ geocodeAddress: vi.fn() }))
vi.mock('../../services/geocoding/autocompleteService', () => ({
  fetchAutocompleteSuggestions: vi.fn(async () => ({ suggestions: [] })),
}))

const stop = (note: string) =>
  ({
    id: 'stop-1',
    label: 'Moab',
    address: 'Moab, UT, USA',
    startDate: '',
    endDate: '',
    status: 'idle',
    location: { lat: 38.57, lng: -109.55 },
    note,
  }) as TripStop

const saveEdit = async (note: string) => {
  const onUpdateStop = vi.fn()
  const { result } = renderHook(() =>
    useStopDrawer({ onAddStop: vi.fn(), onRemoveStop: vi.fn(), onUpdateStop }),
  )
  act(() => result.current.openEditDrawer(stop(note)))
  await act(() => result.current.saveDrawerChanges())
  return { onUpdateStop, result }
}

describe('useStopDrawer note limit', () => {
  it('does not save or close while the note is over the limit', async () => {
    const { onUpdateStop, result } = await saveEdit('x'.repeat(STOP_NOTE_MAX_LENGTH + 1))

    expect(onUpdateStop).not.toHaveBeenCalled()
    expect(result.current.drawerState.isOpen).toBe(true)
  })

  it('saves a note at the limit', async () => {
    const { onUpdateStop } = await saveEdit('x'.repeat(STOP_NOTE_MAX_LENGTH))

    expect(onUpdateStop).toHaveBeenCalledTimes(1)
  })
})
