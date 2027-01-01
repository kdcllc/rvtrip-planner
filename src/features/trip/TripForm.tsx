import './StopList.css'
import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Icon } from '../../components/common/Icon'
import { MEDIA } from '../../config/layout'
import { useCampgroundSearch } from '../../hooks/useCampgroundSearch'
import { useLocalStorage } from '../../hooks/useLocalStorage'
import type { StopForecast } from '../../domain/weather/types'
import type { TripStop } from '../../domain/trip/types'
import { StopDrawer } from './StopDrawer'
import type { MapBounds } from '../../services/campsiteSearch'
import { TripStays } from './TripStays'
import { StopCard } from './StopCard'
import { CampgroundPanel } from './CampgroundPanel'
import { StopsSelectionBar } from './StopsSelectionBar'
import { useStopDrawer } from './useStopDrawer'

type TripFormProps = {
  stops: TripStop[]
  onAddStop: (stop: TripStop) => void
  onRemoveStop: (stopId: string) => void
  onUpdateStop: (stopId: string, updates: Partial<TripStop>) => void
  onReorderStop: (stopId: string, direction: 'up' | 'down') => void
  weatherByStopId?: Record<string, StopForecast>
  weatherErrors?: Record<string, string>
  selectedStopIds: Set<string>
  onToggleStopSelection: (stopId: string) => void
  onSelectAllStops: () => void
  onClearStopSelection: () => void
  mapBounds?: MapBounds
  currentStopId?: string | null
  autoFocusStopId?: string | null
  autoFocusKey?: string
  onCurrentStopChange?: (stopId: string | null) => void
  onSelectStop?: (stopId: string) => void
  onPreviewStop?: (stopId: string | null) => void
  /** Where the stop drawer is portalled; rendered in place when not given. */
  overlayContainer?: HTMLElement | null
  /** Adds the Campgrounds action to stop cards. */
  enableCampgroundSearch?: boolean
}

export type TripFormRef = {
  openAddDrawer: () => void
  closeCampgrounds: () => void
}

const scrollBehavior = (): ScrollBehavior =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia(MEDIA.reducedMotion).matches
    ? 'auto'
    : 'smooth'

const findStopRow = (list: HTMLElement | null, stopId: string) =>
  Array.from(
    list?.querySelectorAll<HTMLElement>('.stop-item[data-stop-id]') ?? []
  ).find((row) => row.dataset.stopId === stopId)

/** Closest ancestor that really scrolls vertically; the page itself never counts. */
const findScroller = (element: HTMLElement) => {
  let node = element.parentElement
  while (node && node !== document.body && node !== document.documentElement) {
    const { overflowY } = window.getComputedStyle(node)
    if (/auto|scroll/.test(overflowY) && node.scrollHeight > node.clientHeight) {
      return node
    }
    node = node.parentElement
  }
  return null
}

export const TripForm = forwardRef<TripFormRef, TripFormProps>(function TripForm({
  stops,
  onAddStop,
  onRemoveStop,
  onUpdateStop,
  onReorderStop,
  weatherByStopId = {},
  weatherErrors = {},
  selectedStopIds,
  onToggleStopSelection,
  onSelectAllStops,
  onClearStopSelection,
  mapBounds,
  currentStopId,
  autoFocusStopId,
  autoFocusKey,
  onCurrentStopChange,
  onSelectStop,
  onPreviewStop,
  overlayContainer,
  enableCampgroundSearch = false,
}: TripFormProps, ref) {
  const listRef = useRef<HTMLDivElement>(null)
  const [isStaysOpen, setIsStaysOpen] = useLocalStorage('rvtrip.staysOpen', true)
  const staysId = useId()

  const {
    drawerState,
    drawerFormValues,
    isDirty,
    isNoteOverLimit,
    drawerValidationState,
    drawerPredictions,
    drawerError,
    drawerErrorField,
    drawerErrorKey,
    isValidatingAddress,
    openAddDrawer,
    openEditDrawer,
    closeDrawer,
    saveDrawerChanges,
    handleDrawerDelete,
    handleDrawerFieldChange,
    handleGenerateTruckMapUrl,
    selectDrawerPrediction,
    validateCurrentAddress,
  } = useStopDrawer({ onAddStop, onRemoveStop, onUpdateStop })

  const { clear: clearCampgrounds } = useCampgroundSearch()
  const [campgroundStopId, setCampgroundStopId] = useState<string | null>(null)
  const openStop = stops.find((stop) => stop.id === campgroundStopId)
  const campgroundStop = openStop?.location
    ? { ...openStop, location: openStop.location }
    : null
  const isStopGone = campgroundStopId !== null && !campgroundStop

  const closeCampgrounds = () => {
    if (campgroundStopId === null) return
    setCampgroundStopId(null)
    clearCampgrounds()
  }

  // The stop was removed or another trip was loaded: close, then clear after the commit.
  const [droppedCount, setDroppedCount] = useState(0)
  if (isStopGone) {
    setCampgroundStopId(null)
    setDroppedCount((count) => count + 1)
  }
  useEffect(() => {
    if (droppedCount > 0) clearCampgrounds()
  }, [droppedCount, clearCampgrounds])

  // Back and Escape return focus to the button that opened the panel.
  const handleCampgroundsBack = () => {
    const stopId = campgroundStopId
    if (stopId === null) return
    flushSync(closeCampgrounds)
    findStopRow(listRef.current, stopId)
      ?.querySelector<HTMLElement>('[data-campgrounds-button]')
      ?.focus()
  }

  // Expose the drawer and the panel to external callers
  useImperativeHandle(ref, () => ({
    openAddDrawer,
    // Flushed, so the itinerary is visible again when the caller continues.
    closeCampgrounds: () => flushSync(closeCampgrounds),
  }))

  // Bring the preferred stop into view when the key changes
  useEffect(() => {
    if (!autoFocusStopId || !findStopRow(listRef.current, autoFocusStopId)) return
    const frame = window.requestAnimationFrame(() => {
      findStopRow(listRef.current, autoFocusStopId)?.scrollIntoView?.({
        block: 'nearest',
        behavior: scrollBehavior(),
      })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [autoFocusKey, autoFocusStopId])

  // Stays row click: scroll the row's container only, so the page never jumps
  const handleStayClick = (stopId: string) => {
    const row = findStopRow(listRef.current, stopId)
    const scroller = row ? findScroller(row) : null
    if (row && typeof scroller?.scrollTo === 'function') {
      const top =
        scroller.scrollTop +
        row.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top
      scroller.scrollTo({ top, behavior: scrollBehavior() })
    }
    onCurrentStopChange?.(stopId)
    onSelectStop?.(stopId)
  }

  const drawer = (
    <StopDrawer
      isOpen={drawerState.isOpen}
      stop={drawerState.stopId ? stops.find((s) => s.id === drawerState.stopId) ?? null : null}
      mode={drawerState.mode}
      predictions={drawerPredictions}
      validationState={drawerValidationState}
      error={drawerError}
      errorField={drawerErrorField}
      errorKey={drawerErrorKey}
      formValues={drawerFormValues}
      isDirty={isDirty}
      isNoteOverLimit={isNoteOverLimit}
      mapBounds={mapBounds}
      isValidatingAddress={isValidatingAddress}
      onFieldChange={handleDrawerFieldChange}
      onSelectPrediction={selectDrawerPrediction}
      onGenerateSourceUrl={handleGenerateTruckMapUrl}
      onValidateCurrentAddress={validateCurrentAddress}
      onSave={saveDrawerChanges}
      onCancel={closeDrawer}
      onDelete={drawerState.mode === 'edit' ? handleDrawerDelete : undefined}
    />
  )

  return (
    <div className="form-wrap">
      <div className="panel-header">
        <div>
          <h2>Trip stops</h2>
          <p>List each stop with dates and an address.</p>
        </div>
        <div className="stop-header-actions">
          <span className="chip">{stops.length} planned</span>
        </div>
      </div>

      {stops.length > 0 && (
        <StopsSelectionBar
          stopCount={stops.length}
          selectedCount={selectedStopIds.size}
          onSelectAllStops={onSelectAllStops}
          onClearStopSelection={onClearStopSelection}
        />
      )}

      {campgroundStop ? (
        <CampgroundPanel
          key={campgroundStop.id}
          stop={campgroundStop}
          onUpdateStop={onUpdateStop}
          onClose={handleCampgroundsBack}
        />
      ) : null}

      <div ref={listRef} className="stop-list" hidden={Boolean(campgroundStop)}>
        {stops.length === 0 ? (
          <div className="empty-state">
            <p>No stops yet. Start by adding your first destination.</p>
          </div>
        ) : (
          <ol className="stop-itinerary" aria-label="Trip stops">
            {stops.map((stop, index) => (
              <StopCard
                key={stop.id}
                stops={stops}
                index={index}
                isCurrent={currentStopId === stop.id}
                isSelected={selectedStopIds.has(stop.id)}
                forecast={weatherByStopId[stop.id]}
                weatherError={weatherErrors[stop.id]}
                onToggleStopSelection={onToggleStopSelection}
                onReorderStop={onReorderStop}
                openEditDrawer={openEditDrawer}
                onFindCampgrounds={enableCampgroundSearch ? setCampgroundStopId : undefined}
                onCurrentStopChange={onCurrentStopChange}
                onSelectStop={onSelectStop}
                onPreviewStop={onPreviewStop}
              />
            ))}
          </ol>
        )}
        <button className="primary stop-add" type="button" onClick={openAddDrawer}>
          <Icon name="plus" />
          Add stop
        </button>
      </div>

      {stops.length > 0 && (
        <div className="stop-stays-section" hidden={Boolean(campgroundStop)}>
          <button
            className="ghost stop-stays-toggle"
            type="button"
            aria-expanded={isStaysOpen}
            aria-controls={staysId}
            onClick={() => setIsStaysOpen((open) => !open)}
          >
            Stays
            <Icon name={isStaysOpen ? 'chevron-up' : 'chevron-down'} size={16} />
          </button>
          <div id={staysId} hidden={!isStaysOpen}>
            {isStaysOpen ? (
              <>
                {!stops.some((stop) => stop.startDate && stop.endDate) ? (
                  <p className="muted">Add dates to your stops to see where you stay.</p>
                ) : null}
                <TripStays
                  stops={stops}
                  onStopClick={handleStayClick}
                  onStopPreview={onPreviewStop}
                  currentStopId={currentStopId ?? null}
                />
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Drawer modal for add/edit; portalled into overlayContainer so no parent can
          clip it. Without one it stays here, so it hides along with its planner. */}
      {overlayContainer ? createPortal(drawer, overlayContainer) : drawer}
    </div>
  )
})
