import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TripsState } from '../../domain/trip/types'
import * as storage from '../../services/storage/tripStorage'
import { PlannerHeader } from './PlannerHeader'
import { RETRY_MAX_MS } from './plannerTiming'
import { useTripsPersistence } from './useTripsPersistence'

vi.mock('../../services/storage/tripStorage', () => ({
  loadTrips: vi.fn(),
  saveTrip: vi.fn(),
  deleteTrip: vi.fn(),
  saveTripSelection: vi.fn(),
  importTrips: vi.fn(),
}))
vi.mock('./TripSelector', () => ({
  TripSelector: () => <button type="button">Delete trip</button>,
}))
vi.mock('../../components/common/ThemeToggle', () => ({ ThemeToggle: () => null }))

const saveTrip = vi.mocked(storage.saveTrip)
const failure = { kind: 'error', message: 'offline', retryable: true } as const
const initialState = {
  trips: [{ id: 't1', name: 't1', stops: [], updatedAt: 'old' }],
  currentTripId: 't1',
} as unknown as TripsState

const onSignOut = vi.fn()

function Harness({
  adminEdit,
  savedSelection = 't1',
}: {
  adminEdit?: { owner: { email: string } }
  savedSelection?: string | null
}) {
  const persistence = useTripsPersistence({
    initialState,
    initialVersions: { t1: 1 },
    savedSelection,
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
        isAdmin={adminEdit !== undefined}
        notice=""
        userEmail={null}
        onOpenVehicleSettings={vi.fn()}
        adminEdit={adminEdit}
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

  it('drops the warning once a background retry saves', async () => {
    vi.useFakeTimers()
    try {
      await openPrompt()
      saveTrip.mockResolvedValue({ kind: 'saved', version: 2 })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(RETRY_MAX_MS)
      })
      expect(screen.queryByText(/haven't been saved/)).toBeNull()
      expect(screen.getByText('All changes are saved.')).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Sign out anyway' })).toBeNull()
      await click('Sign out now')
      expect(onSignOut).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('signs out when only the trip selection is still waiting to save', async () => {
    saveTrip.mockResolvedValue({ kind: 'saved', version: 2 })
    vi.mocked(storage.saveTripSelection).mockResolvedValue({ kind: 'database-waking' })
    render(<Harness savedSelection={null} />)
    await click('edit')
    await click('Sign out')
    expect(onSignOut).not.toHaveBeenCalled()
    await click('Sign out now')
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

describe('PlannerHeader admin edit mode', () => {
  const adminEdit = { owner: { email: 'owner@x.test' } }
  const exportsStub = ['Admin', 'Sign out', 'Sync', '📂 Load trip', 'Delete trip']

  it('shows the banner and hides account-level controls', () => {
    render(<Harness adminEdit={adminEdit} />)
    expect(screen.getByRole('status').textContent).toContain("Editing owner@x.test's trip")
    for (const name of exportsStub) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy()
  })

  it('labels the failed-save prompt for leaving, not signing out', async () => {
    render(<Harness adminEdit={adminEdit} />)
    await click('edit')
    await click('Done')
    expect(screen.getByRole('button', { name: 'Leave anyway' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sign out anyway' })).toBeNull()
  })
})

describe('PlannerHeader Admin button focus', () => {
  it('focuses the Admin button when Admin closes, even if it was not focused on open', () => {
    const header = (showAdmin: boolean) => (
      <PlannerHeader
        persistence={{ tripsState: initialState, conflicts: {}, saveBanner: { kind: 'none' }, signOutPrompt: null } as never}
        tripExports={{ showAdmin, setShowAdmin: vi.fn() } as never}
        actions={{} as never}
        hasStops={false}
        isAdmin
        notice=""
        userEmail={null}
        onOpenVehicleSettings={vi.fn()}
      />
    )
    const view = render(header(false))
    const admin = screen.getByRole('button', { name: 'Admin' })
    expect(document.activeElement).not.toBe(admin)
    view.rerender(header(true))
    view.rerender(header(false))
    expect(document.activeElement).toBe(admin)
  })
})
