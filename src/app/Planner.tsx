import { useMemo, useState } from 'react'
import './App.css'
import { useTripFuelPricing } from '../features/trip/useTripFuelPricing'
import { useTripTotals } from '../features/trip/useTripTotals'
import { useTripActions } from '../features/trip/useTripActions'
import { TripMap } from '../features/map/TripMap'
import { TripForm } from '../features/trip/TripForm'
import type { TripsState } from '../domain/trip/types'
import { PlannerHeader } from '../features/trip/PlannerHeader'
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
}: PlannerProps) {
  const persistence = useTripsPersistence({
    initialState,
    initialVersions,
    savedSelection,
    onSessionExpired,
    onSignOut,
  })
  const {
    tripsState,
    setTripsState,
    recordTripDelete,
    importIntoAccount,
    notifySessionExpired,
  } = persistence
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
  })
  const pricing = useTripFuelPricing({ currentTrip, currentStops, setTripsState })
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
    <div className="app-shell">
      {isAdminOpen ? (
        <AdminView
          currentUser={{ email: userEmail ?? '' }}
          onBack={() => setShowAdmin(false)}
          onSessionExpired={() => notifySessionExpired()}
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
            onOpenVehicleSettings={() => setShowVehicleSettings(true)}
          />
          <TripSummaryCard
            stopCount={currentStops.length}
            hasTrip={Boolean(currentTrip)}
            totals={totals}
            pricing={pricing}
            onManageVehicles={() => setShowVehicleSettings(true)}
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
        <ImportTripModal
          isOpen={showImportModal}
          onImport={handleImportTrips}
          onClose={() => setShowImportModal(false)}
        />
        <DeleteTripModal
          isOpen={Boolean(pendingDeleteTripId)}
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
