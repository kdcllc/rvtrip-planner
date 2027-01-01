import './CampgroundPanel.css'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { Campground, CampgroundSource, Hookup } from '@contract/campground'
import { Icon } from '../../components/common/Icon'
import { bookingLink, bookingNote } from '../../domain/campsite/bookingLinks'
import { stayFieldsFor } from '../../domain/campsite/campgrounds'
import { formatDateRangeWithDays } from '../../domain/trip/date'
import { deriveStopLabel, hasStopDates } from '../../domain/trip/stopFields'
import type { TripStop } from '../../domain/trip/types'
import type { CampgroundSearchNotice } from '../../hooks/campgroundSearchContext'
import { useCampgroundSearch } from '../../hooks/useCampgroundSearch'

type CampgroundPanelProps = {
  stop: TripStop & { location: NonNullable<TripStop['location']> }
  onUpdateStop: (stopId: string, updates: Partial<TripStop>) => void
  onClose: () => void
}

const RADIUS_OPTIONS = [10, 25, 50]
const DEFAULT_RADIUS_MI = 25
const PAGE_SIZE = 30

const SOURCE_LABELS: Record<CampgroundSource, string> = {
  'state-park': 'State park',
  ridb: 'Recreation.gov',
  osm: 'OpenStreetMap',
}

const HOOKUP_LABELS: Record<Hookup, string | null> = {
  none: null,
  electric: 'Electric',
  'water-electric': 'Water & electric',
  full: 'Full hookups available',
}

const NOTICE_TEXT: Record<CampgroundSearchNotice, string> = {
  'osm-unavailable': 'OpenStreetMap results are unavailable right now.',
  'federal-unavailable': 'Federal (Recreation.gov) results are unavailable.',
  'federal-rate-limited': 'Recreation.gov is limiting requests, so some federal details are missing.',
}

const getToday = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function Availability({
  campground,
  stop,
  url,
}: {
  campground: Campground
  stop: TripStop
  url: string
}) {
  const [copyStatus, setCopyStatus] = useState('')
  const datesRef = useRef<HTMLSpanElement>(null)
  const hasDates = hasStopDates(stop)
  const dates = hasDates
    ? formatDateRangeWithDays(stop.startDate, stop.endDate)
    : 'Dates not set'
  const note = bookingNote(
    campground,
    stop.startDate || undefined,
    stop.endDate || undefined,
    getToday()
  )
  const maxNights = campground.bookingWindow?.maxNights

  const copyDates = async () => {
    try {
      await navigator.clipboard.writeText(dates)
      setCopyStatus('Dates copied')
    } catch {
      if (datesRef.current) window.getSelection()?.selectAllChildren(datesRef.current)
      setCopyStatus('Could not copy. The dates are selected.')
    }
  }

  return (
    <div className="campground-availability">
      <div className="campground-dates">
        <span ref={datesRef}>{dates}</span>
        {hasDates ? (
          <button className="ghost" type="button" onClick={() => void copyDates()}>
            Copy dates
          </button>
        ) : null}
      </div>
      <p className="muted" role="status">
        {copyStatus}
      </p>
      {note ? <p>{note}</p> : null}
      {maxNights !== undefined ? <p>{`Max ${maxNights} nights per stay`}</p> : null}
      <a
        className="ghost campground-link"
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open booking site for ${campground.name}`}
      >
        Open booking site
      </a>
    </div>
  )
}

function CampgroundRow({
  campground,
  stop,
  isSelected,
  isUsed,
  onSelect,
  onUse,
}: {
  campground: Campground
  stop: TripStop
  isSelected: boolean
  isUsed: boolean
  onSelect: (id: string) => void
  onUse: (campground: Campground) => void
}) {
  const [isOpen, setIsOpen] = useState(false)
  const availabilityId = useId()
  const url = bookingLink(campground)
  const hookups = campground.hookups ? HOOKUP_LABELS[campground.hookups] : null

  return (
    <li
      className="campground-row"
      data-campground-id={campground.id}
      aria-current={isSelected ? 'true' : undefined}
    >
      <button
        className="campground-select"
        type="button"
        onClick={() => onSelect(campground.id)}
      >
        <span className="campground-name">{campground.name}</span>
        {campground.distanceMi !== undefined ? (
          <span className="muted">{`${campground.distanceMi.toFixed(1)} mi`}</span>
        ) : null}
        <span className="campground-facts">
          {campground.sources.map((source) => (
            <span key={source} className="chip">
              {SOURCE_LABELS[source]}
            </span>
          ))}
          {campground.rvMaxLengthFt ? (
            <span>{`RVs up to ${campground.rvMaxLengthFt} ft`}</span>
          ) : null}
          {hookups ? <span>{hookups}</span> : null}
          {campground.state ? <span>{campground.state}</span> : null}
        </span>
      </button>
      <div className="campground-actions">
        {url ? (
          <button
            className="ghost"
            type="button"
            aria-expanded={isOpen}
            aria-controls={availabilityId}
            aria-label={`Check availability at ${campground.name}`}
            onClick={() => setIsOpen((open) => !open)}
          >
            Check availability
          </button>
        ) : null}
        <button
          className="ghost"
          type="button"
          aria-label={`Use this campground: ${campground.name}`}
          onClick={() => onUse(campground)}
        >
          Use this campground
        </button>
        {isUsed ? (
          <span className="campground-used">
            <Icon name="check" size={16} />
            Stay set
          </span>
        ) : null}
      </div>
      {url ? (
        <div id={availabilityId} hidden={!isOpen}>
          {isOpen ? <Availability campground={campground} stop={stop} url={url} /> : null}
        </div>
      ) : null}
    </li>
  )
}

/** Non-modal campground search for one stop, shown in place of the itinerary. */
export function CampgroundPanel({ stop, onUpdateStop, onClose }: CampgroundPanelProps) {
  const {
    status,
    stopId,
    radiusMi,
    campgrounds,
    notices,
    selectedId,
    search,
    select,
  } = useCampgroundSearch()
  const [radius, setRadius] = useState(DEFAULT_RADIUS_MI)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [usedCampground, setUsedCampground] = useState<Campground | null>(null)
  // "Use" may retitle the stop; the heading keeps the title the panel opened with.
  const [openedLabel] = useState(stop.label)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const hasSearched = useRef(false)
  const headingId = useId()
  const radiusId = useId()

  const isMine = stopId === stop.id
  const isLoading = isMine && status === 'loading'
  const isDone = isMine && status === 'done'
  const sorted = useMemo(
    () => [...campgrounds].sort((a, b) => (a.distanceMi ?? 0) - (b.distanceMi ?? 0)),
    [campgrounds]
  )
  const results = isDone ? sorted : []

  // A pin selected on the map may sit past the rows shown so far.
  const selectedIndex = results.findIndex((campground) => campground.id === selectedId)
  if (selectedIndex >= limit) setLimit(selectedIndex + 1)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    if (hasSearched.current) return
    hasSearched.current = true
    void search(stop.id, stop.location, DEFAULT_RADIUS_MI)
  }, [search, stop.id, stop.location])

  useEffect(() => {
    if (!selectedId) return
    Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-campground-id]') ?? [])
      .find((row) => row.dataset.campgroundId === selectedId)
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedId])

  const runSearch = () => {
    setLimit(PAGE_SIZE)
    setUsedCampground(null)
    void search(stop.id, stop.location, radius)
  }

  const applyCampground = (campground: Campground) => {
    const { sourceName, sourceUrl } = stayFieldsFor(campground)
    // A title matching a listed campground was set by this panel, so it may follow the choice.
    const isDefaultLabel =
      !stop.label ||
      stop.label === stop.address ||
      stop.label === deriveStopLabel(stop.address) ||
      results.some((result) => result.name === stop.label)
    onUpdateStop(stop.id, {
      source: { name: sourceName, url: sourceUrl },
      ...(isDefaultLabel ? { label: campground.name } : {}),
    })
    setUsedCampground(campground)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    event.preventDefault()
    event.stopPropagation()
    onClose()
  }

  let summary = ''
  if (isLoading) summary = 'Searching campgrounds…'
  else if (isDone) {
    summary = results.length
      ? `${results.length} campground${results.length === 1 ? '' : 's'} found`
      : `No campgrounds found within ${radiusMi} mi.`
  }

  return (
    <section className="campground-panel" aria-labelledby={headingId} onKeyDown={handleKeyDown}>
      <button className="ghost campground-back" type="button" onClick={onClose}>
        <Icon name="chevron-left" size={16} />
        Back
      </button>
      <h3 id={headingId} ref={headingRef} tabIndex={-1}>
        {`Campgrounds near ${openedLabel}`}
      </h3>
      <div className="campground-search">
        <label htmlFor={radiusId}>Radius</label>
        <select
          id={radiusId}
          value={radius}
          onChange={(event) => setRadius(Number(event.target.value))}
        >
          {RADIUS_OPTIONS.map((option) => (
            <option key={option} value={option}>{`${option} mi`}</option>
          ))}
        </select>
        <button className="primary" type="button" aria-busy={isLoading} onClick={runSearch}>
          Search
        </button>
      </div>
      <p className="muted" role="status" aria-live="polite">
        {summary}
      </p>
      {isDone
        ? notices.map((notice) => (
            <p key={notice} className="campground-notice">
              {NOTICE_TEXT[notice]}
            </p>
          ))
        : null}
      <p className="campground-stay-status" role="status">
        {usedCampground ? `Stay set to ${usedCampground.name}` : ''}
      </p>
      {results.length > 0 ? (
        <ul ref={listRef} className="campground-list">
          {results.slice(0, limit).map((campground) => (
            <CampgroundRow
              key={campground.id}
              campground={campground}
              stop={stop}
              isSelected={campground.id === selectedId}
              isUsed={campground.id === usedCampground?.id}
              onSelect={select}
              onUse={applyCampground}
            />
          ))}
        </ul>
      ) : null}
      {results.length > limit ? (
        <button className="ghost" type="button" onClick={() => setLimit(limit + PAGE_SIZE)}>
          Show more
        </button>
      ) : null}
      <p className="campground-attribution">
        Data Source:{' '}
        <a href="https://www.recreation.gov" target="_blank" rel="noopener noreferrer">
          Recreation.gov
        </a>
        {' · © '}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
        >
          OpenStreetMap contributors
        </a>
      </p>
    </section>
  )
}
