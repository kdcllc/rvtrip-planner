import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { useTripFuelPricing } from '../features/trip/useTripFuelPricing'
import { useTripTotals } from '../features/trip/useTripTotals'
import { useTripActions } from '../features/trip/useTripActions'
import { TripMap } from '../features/map/TripMap'
import { TripForm } from '../features/trip/TripForm'
import type { TripsState } from '../domain/trip/types'
import { PlannerHeader, SaveBanner } from '../features/trip/PlannerHeader'
import { TripSummaryCard } from '../features/trip/TripSummaryCard'
import { VehicleSettingsModal } from '../features/trip/VehicleSettingsModal'
import { useStopEditing } from '../features/trip/useStopEditing'
import { useStopFocus } from '../features/trip/useStopFocus'
import { useStopWeather } from '../features/weather/useStopWeather'
import { getCurrentTrip } from '../services/storage/tripStorage'
import { useTripsPersistence } from '../features/trip/useTripsPersistence'
import { ImportTripModal } from '../components/common/ImportTripModal'
import { VersionLabel } from '../components/common/VersionLabel'
import { FloatingActionButtons } from '../components/common/FloatingActionButtons'
import { DeleteTripModal } from '../components/common/DeleteTripModal'
import { AdminView } from '../features/admin/AdminView'
import { AdminTripEditor } from '../features/admin/AdminTripEditor'
import type { TripsApi } from '../services/storage/tripStorage'
import { useTripExports } from '../features/trip/useTripExports'

type PlannerProps = {
  initialState: TripsState
  /** Server version per trip id (every trip in initialState is already persisted). */
  initialVersions: Record<string, number>
  /** The current-trip id the server already knows about. */
  savedSelection: string | null
  notice: string
  isAdmin: boolean
  onSessionExpired: () => void | Promise<void>
  onSignOut: () => void | Promise<void>
  userEmail: string | null
  /** Where trips are saved; default is the signed-in user's own. Read once on mount. */
  tripsApi?: TripsApi
  /** Set while an admin edits another user's trip. */
  adminEdit?: {
    owner: { id: string; email: string }
    onExit: () => void
    /** The open trip was deleted by its owner. */
    onTripDeleted?: () => void
    /** The stored copy of the open trip cannot be read. Called once. */
    onTripUnreadable?: () => void
  }
}

export function Planner({
  initialState,
  initialVersions,
  savedSelection,
  notice,
  isAdmin,
  onSessionExpired,
  onSignOut,
  userEmail,
  tripsApi,
  adminEdit,
}: PlannerProps) {
  const persistence = useTripsPersistence({
    initialState,
    initialVersions,
    savedSelection,
    onSessionExpired,
    onSignOut,
    tripsApi,
  })
  const {
    tripsState,
    setTripsState,
    recordTripDelete,
    importIntoAccount,
    notifySessionExpired,
    focusedTripDeletedRemotely,
    focusedTripUnreadable,
    flush,
    hasUnsaved,
  } = persistence
  // Leave only once everything else is saved. While it is not, stay: the save banner and
  // "Done" still apply, and a later successful retry clears `hasUnsaved` and leaves.
  useEffect(() => {
    if (!focusedTripDeletedRemotely || hasUnsaved) return
    let active = true
    void flush().then((outcome) => {
      if (active && outcome === 'saved') adminEdit?.onTripDeleted?.()
    })
    return () => {
      active = false
    }
  }, [focusedTripDeletedRemotely, hasUnsaved, flush, adminEdit])
  const unreadableReportedRef = useRef(false)
  useEffect(() => {
    if (!focusedTripUnreadable || unreadableReportedRef.current) return
    unreadableReportedRef.current = true
    adminEdit?.onTripUnreadable?.()
  }, [focusedTripUnreadable, adminEdit])
  const currentTrip = getCurrentTrip(tripsState)
  const currentStops = useMemo(() => currentTrip?.stops ?? [], [currentTrip])
  const {
    selectedStopIds,
    mapBounds,
    setMapBounds,
    currentStopId,
    previewStopId,
    setPreviewStopId,
    mapFocusRequest,
    isMapVisible,
    tripFormRef,
    preferredStopId,
    stopDateSignature,
    toggleStopSelection,
    selectAllStops,
    clearStopSelection,
    handleStopHover,
    handleSelectStop,
    handleStopDoubleClick,
    handleScrollToMap,
    handleAddStop,
    reset: resetFocus,
  } = useStopFocus(currentTrip, currentStops)
  const {
    weatherByStopId,
    weatherErrors,
    clearStop,
    reset: resetWeather,
  } = useStopWeather(currentStops)
  const { addStop, removeStop, updateStop, reorderStops } = useStopEditing({
    currentTrip,
    currentStops,
    setTripsState,
    clearStop,
    backfill: !adminEdit,
  })
  const pricing = useTripFuelPricing({
    currentTrip,
    currentStops,
    setTripsState,
    persistDerived: !adminEdit,
  })
  const { tripVehicle, startState, gasPriceByState } = pricing
  const totals = useTripTotals(currentStops)
  const tripExports = useTripExports({
    tripsState,
    currentTrip,
    selectedStopIds,
    weatherByStopId,
    totals,
  })
  const {
    showImportModal,
    setShowImportModal,
    showAdmin,
    setShowAdmin,
    setImportError,
    setImportStatus,
  } = tripExports
  const actions = useTripActions({
    setTripsState,
    recordTripDelete,
    importIntoAccount,
    resetFocus,
    resetWeather,
    setImportError,
    setImportStatus,
  })
  const {
    pendingDeleteTripId,
    handleCancelDeleteTrip,
    handleConfirmDeleteTrip,
    handleImportTrips,
  } = actions
  const [showVehicleSettings, setShowVehicleSettings] = useState(false)
  const isAdminOpen = isAdmin && showAdmin
  return (
    // In admin mode this planner already sits inside the outer app shell.
    <div
      className={adminEdit ? undefined : 'app-shell'}
      style={adminEdit ? { display: 'contents' } : undefined}
    >
      {isAdminOpen ? (
        <div style={{ display: 'contents' }}>
          <SaveBanner persistence={persistence} />
        </div>
      ) : null}
      {isAdminOpen ? (
        <AdminView
          currentUser={{ email: userEmail ?? '' }}
          onBack={() => setShowAdmin(false)}
          onSessionExpired={() => notifySessionExpired()}
          renderTripEditor={({ owner, tripId, onExit }) => (
            <AdminTripEditor
              key={`${owner.id}:${tripId}`}
              owner={owner}
              tripId={tripId}
              onExit={onExit}
              onSessionExpired={() => notifySessionExpired()}
              renderPlanner={(args) => (
                <Planner
                  {...args}
                  savedSelection={args.initialState.currentTripId}
                  notice=""
                  isAdmin={false}
                  userEmail={userEmail}
                  onSessionExpired={onSessionExpired}
                  // "Done" and "Leave anyway" leave the editor; they never sign out.
                  onSignOut={args.adminEdit.onExit}
                />
              )}
            />
          )}
        />
      ) : null}
      {/* Hidden rather than unmounted, so the planner keeps its state while Admin is open. */}
      <div style={{ display: isAdminOpen ? 'none' : 'contents' }}>
        <header className="hero">
          <PlannerHeader
            persistence={persistence}
            tripExports={tripExports}
            actions={actions}
            hasStops={currentStops.length > 0}
            isAdmin={isAdmin}
            notice={notice}
            userEmail={userEmail}
            adminEdit={adminEdit}
            onOpenVehicleSettings={() => setShowVehicleSettings(true)}
          />
          <TripSummaryCard
            stopCount={currentStops.length}
            hasTrip={Boolean(currentTrip)}
            totals={totals}
            pricing={pricing}
            onManageVehicles={() => setShowVehicleSettings(true)}
            vehicleLocked={Boolean(adminEdit)}
          />
        </header>

        <main className="grid">
          <section className="panel panel-map">
            <TripMap
              stops={currentStops}
              onBoundsChange={setMapBounds}
              onStopHover={handleStopHover}
              onStopDoubleClick={handleStopDoubleClick}
              highlightStopId={previewStopId ?? currentStopId}
              focusRequest={mapFocusRequest}
            />
          </section>

          <section className="panel panel-form">
            <TripForm
              ref={tripFormRef}
              stops={currentStops}
              onAddStop={addStop}
              onRemoveStop={removeStop}
              onUpdateStop={updateStop}
              onReorderStop={reorderStops}
              weatherByStopId={weatherByStopId}
              weatherErrors={weatherErrors}
              selectedStopIds={selectedStopIds}
              onToggleStopSelection={toggleStopSelection}
              onSelectAllStops={selectAllStops}
              onClearStopSelection={clearStopSelection}
              mapBounds={mapBounds}
              currentStopId={currentStopId}
              autoFocusStopId={preferredStopId}
              autoFocusKey={stopDateSignature}
              onCurrentStopChange={handleStopHover}
              onSelectStop={handleSelectStop}
              onPreviewStop={setPreviewStopId}
            />
          </section>
        </main>
        <VersionLabel />

        <VehicleSettingsModal
          isOpen={showVehicleSettings}
          selectedVehicleId={tripVehicle.id}
          gasPrice={startState ? gasPriceByState[startState] : undefined}
          onClose={() => setShowVehicleSettings(false)}
        />
        {adminEdit ? null : (
          <ImportTripModal
            isOpen={showImportModal}
            onImport={handleImportTrips}
            onClose={() => setShowImportModal(false)}
          />
        )}
        <DeleteTripModal
          isOpen={!adminEdit && Boolean(pendingDeleteTripId)}
          tripName={
            pendingDeleteTripId
              ? tripsState.trips.find((t) => t.id === pendingDeleteTripId)?.name ?? 'Unknown trip'
              : ''
          }
          stopCount={
            pendingDeleteTripId
              ? tripsState.trips.find((t) => t.id === pendingDeleteTripId)?.stops.length ?? 0
              : 0
          }
          onConfirm={handleConfirmDeleteTrip}
          onCancel={handleCancelDeleteTrip}
        />
        <FloatingActionButtons
          onAddStop={handleAddStop}
          onScrollToMap={handleScrollToMap}
          showScrollToMap={!isMapVisible}
        />
      </div>
    </div>
  )
}
