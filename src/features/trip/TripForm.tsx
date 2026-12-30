import { forwardRef, useImperativeHandle } from 'react'
import type { StopForecast } from '../../domain/weather/types'
import type { TripStop } from '../../domain/trip/types'
import { StopDrawer } from './StopDrawer'
import type { MapBounds } from '../../services/campsiteSearch'
import { TripTimeline } from './TripTimeline'
import { StopCard } from './StopCard'
import { StopsSelectionBar } from './StopsSelectionBar'
import { useStopDrawer } from './useStopDrawer'
import { useStopsCarousel } from './useStopsCarousel'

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
}

export type TripFormRef = {
  openAddDrawer: () => void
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
}: TripFormProps, ref) {
  const {
    carouselRef,
    scrollStopsCarousel,
    handleTimelineStopClick,
    handleTimelineStopDetails,
  } = useStopsCarousel({
    stops,
    autoFocusStopId,
    autoFocusKey,
    onCurrentStopChange,
    onSelectStop,
  })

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

      <button 
        className="primary" 
        type="button" 
        onClick={openAddDrawer}
        style={{ width: '100%' }}
      >
        Add stop
      </button>

      {stops.length > 0 && (
        <StopsSelectionBar
          stopCount={stops.length}
          selectedCount={selectedStopIds.size}
          onSelectAllStops={onSelectAllStops}
          onClearStopSelection={onClearStopSelection}
        />
      )}

      {/* Timeline - shows visual overview of trip dates */}
      <TripTimeline
        stops={stops}
        onStopClick={handleTimelineStopClick}
        onStopDetails={handleTimelineStopDetails}
        onStopPreview={onPreviewStop}
        currentStopId={currentStopId ?? null}
        actions={
          stops.length > 0 ? (
            <div
              className="stop-carousel-controls"
              role="group"
              aria-label="Scroll trip stops"
            >
              <button
                className="ghost small"
                type="button"
                onClick={() => scrollStopsCarousel('left')}
                aria-label="Scroll stops left"
                title="Scroll stops left"
              >
                ←
              </button>
              <button
                className="ghost small"
                type="button"
                onClick={() => scrollStopsCarousel('right')}
                aria-label="Scroll stops right"
                title="Scroll stops right"
              >
                →
              </button>
            </div>
          ) : undefined
        }
      />

      <div
        ref={carouselRef}
        className={`stop-list ${stops.length === 0 ? 'stop-list--empty' : ''}`}
        role="region"
        aria-label="Trip stops carousel"
      >
        {stops.length === 0 ? (
          <div className="empty-state">
            <p>No stops yet. Start by adding your first destination.</p>
          </div>
        ) : (
          stops.map((stop, index) => (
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
            />
          ))
        )}
      </div>

      {/* Drawer modal for add/edit */}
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
    </div>
  )
})
