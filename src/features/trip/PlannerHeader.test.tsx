import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TripsState } from '../../domain/trip/types'
import * as storage from '../../services/storage/tripStorage'
import { ThemeContext } from '../../hooks/themeContext'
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
// Renders the real toggle only for tests that supply a theme.
vi.mock('../../components/common/ThemeToggle', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../components/common/ThemeToggle')>()
  const { useContext } = await import('react')
  const { ThemeContext } = await import('../../hooks/themeContext')
  return { ThemeToggle: () => (useContext(ThemeContext) ? <actual.ThemeToggle /> : null) }
})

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
  const exportsStub = ['Admin', 'Sign out', 'Sync', 'Delete trip']

  it('shows the banner and hides account-level controls', () => {
    render(<Harness adminEdit={adminEdit} />)
    expect(screen.getByRole('status').textContent).toContain("Editing owner@x.test's trip")
    for (const name of exportsStub) expect(screen.queryByRole('button', { name })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitem', { name: 'Save trip' })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: 'Load trip' })).toBeNull()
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

describe('PlannerHeader actions', () => {
  afterEach(() => vi.unstubAllGlobals())

  const setup = ({ hasStops = true, isAdmin = true } = {}) => {
    const spies = {
      exportTrips: vi.fn(),
      exportAllTrips: vi.fn(),
      setShowImportModal: vi.fn(),
      exportCalendar: vi.fn(),
      exportTripPdf: vi.fn(),
      setShowAdmin: vi.fn(),
      syncTrips: vi.fn(),
      handleSignOutClick: vi.fn(),
      onOpenVehicleSettings: vi.fn(),
    }
    render(
      <PlannerHeader
        persistence={
          {
            tripsState: initialState,
            conflicts: {},
            saveBanner: { kind: 'none' },
            signOutPrompt: null,
            syncTrips: spies.syncTrips,
            handleSignOutClick: spies.handleSignOutClick,
          } as never
        }
        tripExports={spies as never}
        actions={{} as never}
        hasStops={hasStops}
        isAdmin={isAdmin}
        notice="Heads up"
        userEmail={null}
        onOpenVehicleSettings={spies.onOpenVehicleSettings}
      />,
    )
    return spies
  }
  const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  const choose = (name: string) => {
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name }))
  }
  const menuActions = [
    ['Save trip', 'exportTrips'],
    ['Download all trips', 'exportAllTrips'],
    ['Load trip', 'setShowImportModal'],
    ['Export to Calendar', 'exportCalendar'],
    ['Print / PDF', 'exportTripPdf'],
    ['Vehicle Settings', 'onOpenVehicleSettings'],
  ] as const
  const accountActions = [
    ['Admin', 'setShowAdmin'],
    ['Sync', 'syncTrips'],
    ['Sign out', 'handleSignOutClick'],
  ] as const

  it('calls each handler from the visible buttons and the menu', () => {
    const spies = setup()
    for (const [name, spy] of accountActions) {
      fireEvent.click(screen.getByRole('button', { name }))
      expect(spies[spy]).toHaveBeenCalledTimes(1)
    }
    for (const [name, spy] of menuActions) {
      choose(name)
      expect(spies[spy]).toHaveBeenCalledTimes(1)
    }
    expect(screen.getByText('Heads up')).toBeTruthy()
  })

  it('moves account actions into the menu on mobile', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const spies = setup()
    for (const [name, spy] of accountActions) {
      expect(screen.queryByRole('button', { name })).toBeNull()
      choose(name)
      expect(spies[spy]).toHaveBeenCalledTimes(1)
    }
    expect(screen.getByRole('button', { name: 'More actions' })).toHaveFocus()
    expect(screen.getByText('All changes saved')).toBeTruthy()
  })

  it('disables stop-dependent items and hides Admin from non-admins', () => {
    setup({ hasStops: false, isAdmin: false })
    expect(screen.queryByRole('button', { name: 'Admin' })).toBeNull()
    openMenu()
    for (const name of ['Export to Calendar', 'Print / PDF']) {
      expect(screen.getByRole('menuitem', { name })).toHaveAttribute('aria-disabled', 'true')
    }
  })
})

const stubMobile = () =>
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))

const stubHeader = ({
  persistence = {},
  showAdmin = false,
  adminEdit,
}: {
  persistence?: object
  showAdmin?: boolean
  adminEdit?: { owner: { email: string } }
} = {}) => (
  <PlannerHeader
    persistence={
      {
        tripsState: initialState,
        conflicts: {},
        saveBanner: { kind: 'none' },
        signOutPrompt: null,
        hasUnsaved: false,
        ...persistence,
      } as never
    }
    tripExports={{ showAdmin, setShowAdmin: vi.fn() } as never}
    actions={{} as never}
    hasStops={false}
    isAdmin
    notice=""
    userEmail={null}
    onOpenVehicleSettings={vi.fn()}
    adminEdit={adminEdit}
  />
)

const trigger = () => screen.getByRole('button', { name: 'More actions' })

describe('PlannerHeader mobile focus and state', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('returns focus to the menu trigger on sign-out Cancel', () => {
    stubMobile()
    render(stubHeader({ persistence: { signOutPrompt: {}, cancelSignOut: vi.fn() } }))
    expect(trigger()).not.toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(trigger()).toHaveFocus()
  })

  it('returns focus to the menu trigger when Admin closes', () => {
    stubMobile()
    const view = render(stubHeader())
    view.rerender(stubHeader({ showAdmin: true }))
    expect(trigger()).not.toHaveFocus()
    view.rerender(stubHeader())
    expect(trigger()).toHaveFocus()
  })

  it('omits account-level items from the menu in admin edit', () => {
    stubMobile()
    render(stubHeader({ adminEdit: { owner: { email: 'owner@x.test' } } }))
    fireEvent.click(trigger())
    expect(screen.getByRole('menuitem', { name: 'Save trip' })).toBeTruthy()
    for (const name of ['Sync', 'Admin', 'Sign out', 'Load trip']) {
      expect(screen.queryByRole('menuitem', { name })).toBeNull()
    }
  })

  it.each([
    ['Save conflict', { conflicts: { t1: {} } }],
    ['Not saved', { saveBanner: { kind: 'error', message: 'offline' } }],
    ['Saving…', { hasUnsaved: true }],
  ])('shows the "%s" indicator', (text, persistence) => {
    stubMobile()
    render(stubHeader({ persistence }))
    expect(screen.getByText(text)).toBeTruthy()
  })

  it('shows visible "Syncing…" status while syncing', () => {
    stubMobile()
    render(stubHeader({ persistence: { isSyncing: true } }))
    expect(screen.getByText('Syncing…')).toBeTruthy()
  })
})

describe('PlannerHeader theme control', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each(['desktop', 'mobile'])('calls toggleTheme on %s', (layout) => {
    if (layout === 'mobile') stubMobile()
    const toggleTheme = vi.fn()
    render(
      <ThemeContext.Provider value={{ theme: 'light', toggleTheme } as never}>
        {stubHeader()}
      </ThemeContext.Provider>,
    )
    if (layout === 'mobile') fireEvent.click(trigger())
    const role = layout === 'mobile' ? 'menuitem' : 'button'
    fireEvent.click(screen.getByRole(role, { name: 'Switch to dark theme' }))
    expect(toggleTheme).toHaveBeenCalledTimes(1)
  })
})

describe('PlannerHeader live regions', () => {
  const renderStrip = (exportsState: object) => {
    const persistence = {
      tripsState: initialState,
      hasUnsaved: false,
      isSyncing: true,
      syncMessage: 'synced',
      signOutPrompt: null,
      saveBanner: { kind: 'waking', editsKept: true },
      conflicts: {},
    }
    return render(
      <PlannerHeader
        persistence={persistence as never}
        tripExports={exportsState as never}
        actions={{} as never}
        hasStops={false}
        isAdmin={false}
        notice=""
        userEmail={null}
        onOpenVehicleSettings={vi.fn()}
      />,
    )
  }

  afterEach(() => vi.unstubAllGlobals())

  it('gives each mobile message one live role, none nested', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const { container } = renderStrip({
      isExportingPdf: true,
      importStatus: 'imported',
      printStatus: 'printed',
      importError: 'bad import',
      printError: 'bad print',
    })
    for (const text of ['Syncing…', 'Generating PDF...', 'imported', 'printed']) {
      expect(screen.getByText(text)).toHaveAttribute('role', 'status')
    }
    for (const text of ['bad import', 'bad print']) {
      expect(screen.getByText(text)).toHaveAttribute('role', 'alert')
    }
    expect(screen.getByText('Database is waking up — your edits are kept. Retrying…')).toBeTruthy()
    expect(container.querySelector('.app-bar-save-state')).not.toHaveAttribute('aria-live')
    expect(container.querySelector('[aria-live]')).toBeNull()
    expect(
      container.querySelectorAll('[role=status] [role=status], [role=status] [role=alert], [role=alert] [role=status]'),
    ).toHaveLength(0)
  })
})
