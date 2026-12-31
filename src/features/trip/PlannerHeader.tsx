import { useEffect, useRef } from 'react'
import './PlannerHeader.css'
import { TripSelector } from './TripSelector'
import { ThemeToggle } from '../../components/common/ThemeToggle'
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
          Saving… the database is waking up, retrying automatically.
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
  const signOutRef = useRef<HTMLButtonElement>(null)
  const retrySaveRef = useRef<HTMLButtonElement>(null)
  const isPromptOpen = signOutPrompt !== null
  useEffect(() => {
    if (isPromptOpen) retrySaveRef.current?.focus()
  }, [isPromptOpen])
  // The header is only hidden while Admin is open, so focus its button once it shows again.
  const adminRef = useRef<HTMLButtonElement>(null)
  const wasAdminOpenRef = useRef(false)
  useEffect(() => {
    if (wasAdminOpenRef.current && !showAdmin) adminRef.current?.focus()
    wasAdminOpenRef.current = showAdmin
  }, [showAdmin])
  const isAdminEdit = adminEdit !== undefined
  useEffect(() => {
    if (isAdminEdit) signOutRef.current?.focus()
  }, [isAdminEdit])
  const dismissSignOutPrompt = () => {
    cancelSignOut()
    signOutRef.current?.focus()
  }
  return (
    <div className="hero-intro">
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
      <div className="hero-header">
        <div className="brand">
          <img
            className="brand-logo"
            src="/brand/rv-icon.svg"
            alt="RV Trip Planner logo"
            width={48}
            height={48}
            loading="lazy"
          />
          <div className="brand-text">
            <p className="eyebrow">RV Trip Planner</p>
            <h1>Route, schedule, and weather in one place.</h1>
          </div>
        </div>
        <ThemeToggle />
      </div>
      <p className="hero-subtitle">
        Add each stop with dates, and the planner will map your route and
        pull forecasts for the days you are there.
      </p>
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
      <div className="hero-actions">
        <button className="ghost" type="button" onClick={exportTrips}>
          💾 Save trip
        </button>
        <button
          className="ghost"
          type="button"
          onClick={exportAllTrips}
          disabled={tripsState.trips.length === 0}
        >
          ⬇️ Download all trips
        </button>
        {adminEdit ? null : (
          <button
            className="ghost"
            type="button"
            onClick={() => setShowImportModal(true)}
          >
            📂 Load trip
          </button>
        )}
        <button
          className="ghost"
          type="button"
          onClick={exportCalendar}
          disabled={!hasStops}
        >
          📅 Export to Calendar
        </button>
        <button
          className="ghost"
          type="button"
          onClick={() => void exportTripPdf()}
          disabled={!hasStops || isExportingPdf}
          aria-busy={isExportingPdf}
        >
          {isExportingPdf ? (
            <span className="button-loading">
              <span className="button-loading-spinner" aria-hidden="true" />
              Generating PDF...
            </span>
          ) : (
            'Print / PDF'
          )}
        </button>
        <button
          className="ghost"
          type="button"
          onClick={onOpenVehicleSettings}
        >
          ⛽ Vehicle Settings
        </button>
        {isAdmin && !adminEdit ? (
          <button
            className="ghost"
            type="button"
            ref={adminRef}
            onClick={() => setShowAdmin(true)}
          >
            Admin
          </button>
        ) : null}
        {adminEdit ? null : (
          <button
            className="ghost"
            type="button"
            onClick={() => void handleSignOutClick()}
            title={userEmail ?? undefined}
            ref={signOutRef}
          >
            Sign out
          </button>
        )}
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
        {adminEdit ? null : (
          <button
            className="ghost"
            type="button"
            onClick={() => void syncTrips('manual')}
            disabled={isSyncing}
            aria-busy={isSyncing}
            title="Load your latest trips from the server"
          >
            {isSyncing ? 'Syncing…' : 'Sync'}
          </button>
        )}
        {syncMessage ? <span className="import-status" role="status">{syncMessage}</span> : null}
        {notice ? <span className="import-status" role="status">{notice}</span> : null}
        <SaveBanner persistence={persistence} />
        {importStatus ? (
          <span className="import-status">{importStatus}</span>
        ) : null}
        {importError ? <span className="import-error">{importError}</span> : null}
        {printStatus ? (
          <span className="import-status">{printStatus}</span>
        ) : null}
        {printError ? <span className="import-error">{printError}</span> : null}
      </div>
    </div>
  )
}
