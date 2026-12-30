type StopsSelectionBarProps = {
  stopCount: number
  selectedCount: number
  onSelectAllStops: () => void
  onClearStopSelection: () => void
}

export function StopsSelectionBar({
  stopCount,
  selectedCount,
  onSelectAllStops,
  onClearStopSelection,
}: StopsSelectionBarProps) {
  return (
    <div className="maps-control-bar">
      <div className="maps-controls-left">
        <button
          className="ghost small"
          type="button"
          onClick={onSelectAllStops}
          disabled={selectedCount === stopCount}
        >
          Select all
        </button>
        <button
          className="ghost small"
          type="button"
          onClick={onClearStopSelection}
          disabled={selectedCount === 0}
        >
          Deselect all
        </button>
        <span className="selection-count">
          {selectedCount > 0
            ? `${selectedCount} of ${stopCount} selected`
            : `${stopCount} stop${stopCount === 1 ? '' : 's'}`}
        </span>
      </div>
    </div>
  )
}
