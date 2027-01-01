import { useContext, useEffect, useRef } from 'react'
import './PlannerHeader.css'
import { TripSelector } from './TripSelector'
import { ThemeToggle } from '../../components/common/ThemeToggle'
import { OverflowMenu } from '../../components/common/OverflowMenu'
import { Icon } from '../../components/common/Icon'
import { ThemeContext } from '../../hooks/themeContext'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { MEDIA } from '../../config/layout'
import type { OverflowMenuItem } from './layoutTypes'
import type { useTripActions } from './useTripActions'
import type { useTripExports } from './useTripExports'
import type { useTripsPersistence } from './useTripsPersistence'

type PlannerHeaderProps = {
  persistence: ReturnType<typeof useTripsPersistence>
  tripExports: ReturnType<typeof useTripExports>
  actions: ReturnType<typeof useTripActions>
  hasStops: boolean
  isAdmin: boolean
  notice: string
  userEmail: string | null
  onOpenVehicleSettings: () => void
  /** Admin editing another user's trip: shows a banner and hides account-level controls. */
  adminEdit?: { owner: { email: string } }
}

/** Save progress, save errors and version conflicts. Also shown above the Admin view. */
export function SaveBanner({ persistence }: Pick<PlannerHeaderProps, 'persistence'>) {
  const { tripsState, saveBanner, conflicts, flush, handleKeepMine, handleLoadSaved } = persistence
  return (
    <>
      {saveBanner.kind === 'waking' ? (
        <span className="import-status" role="status">
          {saveBanner.editsKept
            ? 'Database is waking up — your edits are kept. Retrying…'
            : 'Saving… the database is waking up, retrying automatically.'}
        </span>
      ) : null}
      {saveBanner.kind === 'retrying' ? (
        <span className="import-status" role="status">Could not save yet, retrying…</span>
      ) : null}
      {saveBanner.kind === 'error' ? (
        <span className="import-error" role="alert">
          {saveBanner.message}{' '}
          <button className="ghost" type="button" onClick={() => void flush()}>
            Retry now
          </button>
        </span>
      ) : null}
      {Object.keys(conflicts).map((tripId) => (
        <span className="import-error" role="alert" key={tripId}>
          <span>This trip was changed in another tab or device</span>{' '}
          <strong>
            {tripsState.trips.find((t) => t.id === tripId)?.name ?? conflicts[tripId]?.trip.name ?? ''}
          </strong>{' '}
          <button className="ghost" type="button" onClick={() => handleKeepMine(tripId)}>
            Keep my version
          </button>
          <button className="ghost" type="button" onClick={() => handleLoadSaved(tripId)}>
            Load saved version
          </button>
        </span>
      ))}
    </>
  )
}

export function PlannerHeader({
  persistence,
  tripExports,
  actions,
  hasStops,
  isAdmin,
  notice,
  userEmail,
  onOpenVehicleSettings,
  adminEdit,
}: PlannerHeaderProps) {
  const {
    tripsState,
    hasUnsaved,
    isSyncing,
    syncMessage,
    syncTrips,
    handleSignOutClick,
    signOutPrompt,
    retrySignOut,
    signOutAnyway,
    cancelSignOut,
  } = persistence
  const {
    setShowImportModal,
    showAdmin,
    setShowAdmin,
    importError,
    importStatus,
    printError,
    printStatus,
    isExportingPdf,
    exportTrips,
    exportAllTrips,
    handleDownloadTrip,
    exportCalendar,
    exportTripPdf,
  } = tripExports
  const { handleSelectTrip, handleCreateTrip, handleRenameTrip, handleRequestDeleteTrip } = actions
  const isMobile = useMediaQuery(MEDIA.mobile)
  // Optional: only the mobile menu item needs it; ThemeToggle covers the wider layout.
  const themeContext = useContext(ThemeContext)
  const actionsRef = useRef<HTMLDivElement>(null)
  const signOutRef = useRef<HTMLButtonElement>(null)
  const retrySaveRef = useRef<HTMLButtonElement>(null)
  const isPromptOpen = signOutPrompt !== null
  useEffect(() => {
    if (isPromptOpen) retrySaveRef.current?.focus()
  }, [isPromptOpen])
  // On mobile the Admin and Sign out buttons live in the menu, so focus its trigger instead.
  const focusOrMenu = (button: HTMLButtonElement | null) => {
    const target =
      button ?? actionsRef.current?.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')
    target?.focus()
  }
  // The header is only hidden while Admin is open, so focus its button once it shows again.
  const adminRef = useRef<HTMLButtonElement>(null)
  const wasAdminOpenRef = useRef(false)
  useEffect(() => {
    if (wasAdminOpenRef.current && !showAdmin) focusOrMenu(adminRef.current)
    wasAdminOpenRef.current = showAdmin
  }, [showAdmin])
  const isAdminEdit = adminEdit !== undefined
  useEffect(() => {
    if (isAdminEdit) signOutRef.current?.focus()
  }, [isAdminEdit])
  const dismissSignOutPrompt = () => {
    cancelSignOut()
    focusOrMenu(signOutRef.current)
  }
  const syncLabel = isSyncing ? 'Syncing…' : 'Sync'
  const showAdminEntry = isAdmin && !isAdminEdit
  const menuItems: OverflowMenuItem[] = [
    { id: 'save', label: 'Save trip', icon: 'file', onSelect: () => exportTrips() },
    {
      id: 'download-all',
      label: 'Download all trips',
      icon: 'download',
      onSelect: () => exportAllTrips(),
      disabled: tripsState.trips.length === 0,
    },
  ]
  if (!isAdminEdit) {
    menuItems.push({ id: 'load', label: 'Load trip', icon: 'upload', onSelect: () => setShowImportModal(true) })
  }
  menuItems.push(
    {
      id: 'calendar',
      label: 'Export to Calendar',
      icon: 'calendar',
      onSelect: () => exportCalendar(),
      disabled: !hasStops,
    },
    {
      id: 'pdf',
      label: isExportingPdf ? 'Generating PDF...' : 'Print / PDF',
      icon: 'file',
      onSelect: () => void exportTripPdf(),
      disabled: !hasStops || isExportingPdf,
    },
    { id: 'vehicles', label: 'Vehicle Settings', icon: 'fuel', onSelect: onOpenVehicleSettings },
  )
  if (isMobile) {
    if (!isAdminEdit) {
      menuItems.push({
        id: 'sync',
        label: syncLabel,
        icon: 'route',
        onSelect: () => void syncTrips('manual'),
        disabled: isSyncing,
      })
    }
    if (showAdminEntry) {
      menuItems.push({ id: 'admin', label: 'Admin', icon: 'shield', onSelect: () => setShowAdmin(true) })
    }
    if (themeContext) {
      const { theme, toggleTheme } = themeContext
      menuItems.push({
        id: 'theme',
        label: `Switch to ${theme === 'light' ? 'dark' : 'light'} theme`,
        icon: theme === 'light' ? 'sun' : 'moon',
        onSelect: toggleTheme,
      })
    }
    if (!isAdminEdit) {
      menuItems.push({ id: 'sign-out', label: 'Sign out', onSelect: () => void handleSignOutClick() })
    }
  }

  // Compact mobile indicator; the full messages and conflict buttons are under the bar.
  const saveState = () => {
    if (Object.keys(persistence.conflicts).length > 0) return { text: 'Save conflict', ok: false }
    if (persistence.saveBanner.kind === 'error') return { text: 'Not saved', ok: false }
    if (hasUnsaved) return { text: 'Saving…', ok: false }
    return { text: 'All changes saved', ok: true }
  }
  const mobileState = isMobile ? saveState() : null

  return (
    <>
      <div className="app-bar">
        <div className="app-bar-brand">
          <img
            className="app-bar-logo"
            src="/brand/rv-icon.svg"
            alt="RV Trip Planner logo"
            width={32}
            height={32}
          />
          <h1 className="app-bar-name">RV Trip Planner</h1>
        </div>
        {adminEdit ? null : (
          <div className="trip-selector-wrapper">
            <TripSelector
              tripsState={tripsState}
              onSelectTrip={handleSelectTrip}
              onCreateTrip={handleCreateTrip}
              onRequestDelete={handleRequestDeleteTrip}
              onRenameTrip={handleRenameTrip}
              onDownloadTrip={handleDownloadTrip}
            />
          </div>
        )}
        <div className="app-bar-actions" ref={actionsRef}>
          {mobileState ? (
            <span className="app-bar-save-state" title={mobileState.text}>
              <Icon name={mobileState.ok ? 'check' : 'alert'} />
              <span className="app-bar-sr-only">{mobileState.text}</span>
            </span>
          ) : (
            <>
              {showAdminEntry ? (
                <button className="ghost" type="button" ref={adminRef} onClick={() => setShowAdmin(true)}>
                  Admin
                </button>
              ) : null}
              <ThemeToggle />
              {isAdminEdit ? null : (
                <>
                  <button
                    className="ghost"
                    type="button"
                    onClick={() => void handleSignOutClick()}
                    title={userEmail ?? undefined}
                    ref={signOutRef}
                  >
                    Sign out
                  </button>
                  <button
                    className="ghost"
                    type="button"
                    onClick={() => void syncTrips('manual')}
                    disabled={isSyncing}
                    aria-busy={isSyncing}
                    title="Load your latest trips from the server"
                  >
                    {syncLabel}
                  </button>
                </>
              )}
            </>
          )}
          <OverflowMenu label="More actions" items={menuItems} />
        </div>
      </div>
      {adminEdit ? (
        <div className="admin-edit-banner">
          <div role="status" className="admin-edit-banner-text">
            <strong>Editing {adminEdit.owner.email}'s trip — changes save to their account</strong>
            <div>Costs shown are {adminEdit.owner.email}'s saved estimates; their vehicle is locked.</div>
          </div>
          {/* Takes the sign-out button's ref: same flush-then-leave flow and focus return. */}
          <button
            className="ghost admin-edit-banner-done"
            type="button"
            ref={signOutRef}
            onClick={() => void handleSignOutClick()}
          >
            Done
          </button>
        </div>
      ) : null}
      <div className="app-bar-below">
        {signOutPrompt ? (
          <div
            className="signout-prompt"
            onKeyDown={(event) => {
              if (event.key === 'Escape') dismissSignOutPrompt()
            }}
          >
            {hasUnsaved ? (
              <span className="import-error" role="alert">
                Some changes haven't been saved.
                {signOutPrompt.retryFailed ? <span> Retry failed, they are still unsaved.</span> : null}
              </span>
            ) : (
              <span className="import-status" role="status">All changes are saved.</span>
            )}
            <button
              className="ghost"
              type="button"
              ref={retrySaveRef}
              onClick={() => void (hasUnsaved ? retrySignOut() : signOutAnyway())}
            >
              {hasUnsaved ? 'Retry save' : adminEdit ? 'Leave now' : 'Sign out now'}
            </button>
            {hasUnsaved ? (
              <button className="ghost" type="button" onClick={() => void signOutAnyway()}>
                {adminEdit ? 'Leave anyway' : 'Sign out anyway'}
              </button>
            ) : null}
            <button className="ghost" type="button" onClick={dismissSignOutPrompt}>
              Cancel
            </button>
          </div>
        ) : null}
        {isMobile && isSyncing ? <span className="import-status" role="status">Syncing…</span> : null}
        {syncMessage ? <span className="import-status" role="status">{syncMessage}</span> : null}
        {notice ? <span className="import-status" role="status">{notice}</span> : null}
        <SaveBanner persistence={persistence} />
        {isExportingPdf ? <span className="import-status" role="status">Generating PDF...</span> : null}
        {importStatus ? <span className="import-status" role="status">{importStatus}</span> : null}
        {importError ? <span className="import-error" role="alert">{importError}</span> : null}
        {printStatus ? <span className="import-status" role="status">{printStatus}</span> : null}
        {printError ? <span className="import-error" role="alert">{printError}</span> : null}
      </div>
    </>
  )
}
