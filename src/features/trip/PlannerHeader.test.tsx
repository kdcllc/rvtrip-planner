import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TripsState } from '../../domain/trip/types'
import * as storage from '../../services/storage/tripStorage'
import { PlannerHeader } from './PlannerHeader'
import { useTripsPersistence } from './useTripsPersistence'

vi.mock('../../services/storage/tripStorage', () => ({
  loadTrips: vi.fn(),
  saveTrip: vi.fn(),
  deleteTrip: vi.fn(),
  saveTripSelection: vi.fn(),
  importTrips: vi.fn(),
}))
vi.mock('./TripSelector', () => ({ TripSelector: () => null }))
vi.mock('../../components/common/ThemeToggle', () => ({ ThemeToggle: () => null }))

const saveTrip = vi.mocked(storage.saveTrip)
const failure = { kind: 'error', message: 'offline', retryable: true } as const
const initialState = {
  trips: [{ id: 't1', name: 't1', stops: [], updatedAt: 'old' }],
  currentTripId: 't1',
} as unknown as TripsState

const onSignOut = vi.fn()

function Harness() {
  const persistence = useTripsPersistence({
    initialState,
    initialVersions: { t1: 1 },
    savedSelection: 't1',
    onSignOut,
    onSessionExpired: vi.fn(),
  })
  return (
    <>
      <button
        type="button"
        onClick={() =>
          persistence.setTripsState((prev) => ({
            ...prev,
            trips: prev.trips.map((trip) => ({ ...trip, name: 'edited' })),
          }))
        }
      >
        edit
      </button>
      <PlannerHeader
        persistence={persistence}
        tripExports={{} as never}
        actions={{} as never}
        hasStops={false}
        isAdmin={false}
        notice=""
        userEmail={null}
        onOpenVehicleSettings={vi.fn()}
      />
    </>
  )
}

const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })

const openPrompt = async () => {
  render(<Harness />)
  await click('edit')
  await click('Sign out')
}

beforeEach(() => {
  vi.resetAllMocks()
  saveTrip.mockResolvedValue(failure)
})

describe('PlannerHeader sign-out prompt', () => {
  it('announces the warning and focuses Retry save', async () => {
    await openPrompt()
    expect(screen.getByRole('alert')).toHaveTextContent("Some changes haven't been saved.")
    expect(screen.getByRole('button', { name: 'Retry save' })).toHaveFocus()
    expect(onSignOut).not.toHaveBeenCalled()
  })

  it('keeps the prompt with an error line when the retry fails, then signs out on success', async () => {
    await openPrompt()
    await click('Retry save')
    expect(screen.getByRole('alert')).toHaveTextContent('Retry failed')
    expect(onSignOut).not.toHaveBeenCalled()
    saveTrip.mockResolvedValue({ kind: 'saved', version: 2 })
    await click('Retry save')
    expect(onSignOut).toHaveBeenCalledTimes(1)
  })

  it('signs out anyway on request', async () => {
    await openPrompt()
    await click('Sign out anyway')
    expect(onSignOut).toHaveBeenCalledTimes(1)
  })

  it.each(['click', 'Escape'])('keeps the session on Cancel (%s)', async (how) => {
    await openPrompt()
    if (how === 'click') await click('Cancel')
    else {
      await act(async () => {
        fireEvent.keyDown(screen.getByRole('button', { name: 'Retry save' }), { key: 'Escape' })
      })
    }
    expect(screen.queryByRole('button', { name: 'Retry save' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveFocus()
    expect(onSignOut).not.toHaveBeenCalled()
  })
})
