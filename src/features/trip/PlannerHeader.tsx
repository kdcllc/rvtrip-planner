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
}: PlannerHeaderProps) {
  const {
    tripsState,
    saveBanner,
    conflicts,
    isSyncing,
    syncMessage,
    flush,
    syncTrips,
    handleSignOutClick,
    handleKeepMine,
    handleLoadSaved,
  } = persistence
  const {
    setShowImportModal,
    setShowAccessRequests,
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
  return (
    <div className="hero-intro">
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
        <button
          className="ghost"
          type="button"
          onClick={() => setShowImportModal(true)}
        >
          📂 Load trip
        </button>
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
        {isAdmin ? (
          <button
            className="ghost"
            type="button"
            onClick={() => setShowAccessRequests(true)}
          >
            Access requests
          </button>
        ) : null}
        <button
          className="ghost"
          type="button"
          onClick={() => void handleSignOutClick()}
          title={userEmail ?? undefined}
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
          {isSyncing ? 'Syncing…' : 'Sync'}
        </button>
        {syncMessage ? <span className="import-status" role="status">{syncMessage}</span> : null}
        {notice ? <span className="import-status" role="status">{notice}</span> : null}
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
