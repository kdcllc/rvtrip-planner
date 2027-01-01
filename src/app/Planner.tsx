import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComponentProps, CSSProperties, FocusEvent } from 'react'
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
import { BottomSheet } from '../components/common/BottomSheet'
import { Icon } from '../components/common/Icon'
import { MEDIA, SHEET_HALF_RATIO, type SheetSnap } from '../config/layout'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { DeleteTripModal } from '../components/common/DeleteTripModal'
import { AdminView } from '../features/admin/AdminView'
import { AdminTripEditor } from '../features/admin/AdminTripEditor'
import type { TripsApi } from '../services/storage/tripStorage'
import { CampgroundSearchProvider } from '../hooks/CampgroundSearchProvider'
import { useCampgroundSearch } from '../hooks/useCampgroundSearch'
import { useTripExports } from '../features/trip/useTripExports'

/** Visible sheet height on mobile: handle, "Add stop" and the summary chips. */
const MOBILE_PEEK_PX = 168
// Module constants: the map needs its padding from the first render, with a stable identity.
const DESKTOP_MAP_PADDING = { top: 60, right: 60, bottom: 60, left: 60 }
// The right side clears the 44px zoom buttons.
const MOBILE_MAP_PADDING = { top: 40, right: 70, bottom: MOBILE_PEEK_PX, left: 40 }
// At half the sheet covers the lower part of the window (SHEET_HALF_RATIO); the extra keeps a whole pin
// (26px, anchored at its centre) above it. At full the map is hidden: peek padding applies.
const MAP_PIN_CLEARANCE_PX = 16
const halfSheetMapPadding = () => ({
  ...MOBILE_MAP_PADDING,
  bottom: window.innerHeight * SHEET_HALF_RATIO + MAP_PIN_CLEARANCE_PX,
})
const MOBILE_LAYOUT_STYLE = { '--sheet-peek-height': `${MOBILE_PEEK_PX}px` } as CSSProperties

/** The trip map with the campground results of the surrounding provider. */
function PlannerMap({
  onCampgroundTap,
  ...mapProps
}: ComponentProps<typeof TripMap> & { onCampgroundTap: () => void }) {
  const { campgrounds, center, selectedId, select } = useCampgroundSearch()
  const selectCampground = useCallback(
    (id: string) => {
      select(id)
      onCampgroundTap()
    },
    [select, onCampgroundTap],
  )
  return (
    <TripMap
      {...mapProps}
      campgrounds={campgrounds}
      selectedCampgroundId={selectedId}
      campgroundCenter={center}
      onCampgroundSelect={selectCampground}
    />
  )
}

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
    /** Reports whether the stored copy of the open trip cannot be read, on every change. */
    onTripUnreadable?: (unreadable: boolean) => void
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
  useEffect(() => {
    adminEdit?.onTripUnreadable?.(focusedTripUnreadable)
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
    tripFormRef,
    preferredStopId,
    stopDateSignature,
    toggleStopSelection,
    selectAllStops,
    clearStopSelection,
    handleStopHover,
    handleSelectStop,
    handleStopDoubleClick,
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
  const isSheet = useMediaQuery(MEDIA.sheet)
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('peek')
  const mobileMapPadding = useMemo(
    () => (sheetSnap === 'half' ? halfSheetMapPadding() : MOBILE_MAP_PADDING),
    [sheetSnap],
  )
  // State, not a ref: TripForm must re-render once the drawer's portal target exists.
  const [overlayElement, setOverlayElement] = useState<HTMLDivElement | null>(null)
  // Only the mobile sheet can hide content below its peek fold.
  const raiseSheet = useCallback(() => {
    if (isSheet) setSheetSnap((snap) => (snap === 'peek' ? 'half' : snap))
  }, [isSheet])
  // The browser scrolls to a focused control before the raise shrinks the peek area,
  // so scroll to it again once the new layout is in the DOM.
  const focusedPeekControlRef = useRef<Element | null>(null)
  const revealFocusedControl = (event: FocusEvent) => {
    if (!isSheet || sheetSnap !== 'peek') return
    focusedPeekControlRef.current = event.target
    raiseSheet()
  }
  useLayoutEffect(() => {
    if (sheetSnap === 'peek') return
    focusedPeekControlRef.current?.scrollIntoView?.({ block: 'nearest' })
    focusedPeekControlRef.current = null
  }, [sheetSnap])
  // Stable between breakpoint changes: TripMap rebuilds its markers when this changes.
  const revealStop = useCallback(
    (stopId: string) => {
      raiseSheet()
      handleStopDoubleClick(stopId)
    },
    [raiseSheet, handleStopDoubleClick],
  )
  // In admin mode this planner already sits inside the outer app shell.
  let shellClassName: string | undefined
  if (!adminEdit) shellClassName = isAdminOpen ? 'app-shell' : 'app-shell app-shell--planner'
  const layoutClassName = [
    'planner-layout',
    isSheet && 'planner-layout--mobile',
    adminEdit && 'planner-layout--nested',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <div
      className={shellClassName}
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
        <CampgroundSearchProvider tripId={currentTrip?.id ?? null}>
          <div className={layoutClassName} style={isSheet ? MOBILE_LAYOUT_STYLE : undefined}>
            <header className="app-header">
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
            </header>

            {/* One element tree for both layouts, so crossing the breakpoint never remounts. */}
            <BottomSheet
              variant={isSheet ? 'sheet' : 'sidebar'}
              snap={sheetSnap}
              onSnapChange={setSheetSnap}
              label="Trip itinerary"
              peekContent={
                <>
                  {isSheet ? (
                    <button className="primary planner-peek-add" type="button" onClick={handleAddStop}>
                      <Icon name="plus" />
                      Add stop
                    </button>
                  ) : null}
                  {/* Focus on a control below the peek fold brings it into view. */}
                  <div onFocus={revealFocusedControl}>
                    <TripSummaryCard
                      stopCount={currentStops.length}
                      hasTrip={Boolean(currentTrip)}
                      totals={totals}
                      pricing={pricing}
                      onManageVehicles={() => setShowVehicleSettings(true)}
                      vehicleLocked={Boolean(adminEdit)}
                    />
                  </div>
                </>
              }
            >
              <TripForm
                ref={tripFormRef}
                overlayContainer={overlayElement}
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
                enableCampgroundSearch={!adminEdit}
              />
              <VersionLabel />
            </BottomSheet>

            <main className="planner-map">
              <PlannerMap
                onCampgroundTap={raiseSheet}
                stops={currentStops}
                padding={isSheet ? mobileMapPadding : DESKTOP_MAP_PADDING}
                onBoundsChange={setMapBounds}
                onStopHover={handleStopHover}
                onStopDoubleClick={revealStop}
                highlightStopId={previewStopId ?? currentStopId}
                focusRequest={mapFocusRequest}
              />
            </main>
          </div>
        </CampgroundSearchProvider>

        {/* The stop drawer portals here, so it hides along with this planner. */}
        <div className="planner-overlays" ref={setOverlayElement} />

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
      </div>
    </div>
  )
}
