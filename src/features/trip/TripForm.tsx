import './StopList.css'
import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../../components/common/Icon'
import { MEDIA } from '../../config/layout'
import type { StopForecast } from '../../domain/weather/types'
import type { TripStop } from '../../domain/trip/types'
import { StopDrawer } from './StopDrawer'
import type { MapBounds } from '../../services/campsiteSearch'
import { TripTimeline } from './TripTimeline'
import { StopCard } from './StopCard'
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
}

export type TripFormRef = {
  openAddDrawer: () => void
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
}: TripFormProps, ref) {
  const listRef = useRef<HTMLDivElement>(null)
  const [isTimelineOpen, setIsTimelineOpen] = useState(false)
  const timelineId = useId()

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

  // Expose openAddDrawer via ref for external callers
  useImperativeHandle(ref, () => ({
    openAddDrawer,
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

  // Timeline bar click: scroll the row's container only, so the page never jumps
  const handleTimelineStopClick = (stopId: string) => {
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

  // Timeline Details button: bring the stop's row into view
  const handleTimelineStopDetails = (stopId: string) => {
    findStopRow(listRef.current, stopId)?.scrollIntoView({
      behavior: scrollBehavior(),
      block: 'nearest',
      inline: 'center',
    })
    onCurrentStopChange?.(stopId)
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

      <div ref={listRef} className="stop-list">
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
        <div className="stop-timeline-section">
          <button
            className="ghost stop-timeline-toggle"
            type="button"
            aria-expanded={isTimelineOpen}
            aria-controls={timelineId}
            onClick={() => setIsTimelineOpen((open) => !open)}
          >
            Timeline
            <Icon name={isTimelineOpen ? 'chevron-up' : 'chevron-down'} size={16} />
          </button>
          <div id={timelineId} hidden={!isTimelineOpen}>
            {isTimelineOpen ? (
              <>
                {stops.filter((stop) => stop.startDate && stop.endDate).length < 2 ? (
                  <p className="muted">Add dates to at least two stops to see the timeline.</p>
                ) : null}
                <TripTimeline
                  stops={stops}
                  onStopClick={handleTimelineStopClick}
                  onStopDetails={handleTimelineStopDetails}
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
