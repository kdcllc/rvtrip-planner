import { useEffect, useRef, useState } from 'react'
import { TypedConfirm } from '../../components/common/TypedConfirm'
import {
  deleteUserTrip,
  getUserTrips,
  listAdminUsers,
  restoreUserTrip,
} from '../../services/admin/adminClient'
import { formatDateRange } from '../../domain/trip/date'
import type { TripStop } from '../../domain/trip/types'
import type { AdminUserSummary, AdminUserTripsResponse } from '../../types/api'
import type { ApiResult } from '../../types/auth'
import { AdminTripPreview } from './AdminTripPreview'
import './AdminTripsPanel.css'

export interface AdminTripsPanelProps {
  selectedUserId: string | null
  onSelectUser: (id: string) => void
  onSessionExpired: () => void
  /** Omitted when no trip editor is available, which hides Edit. */
  onEditTrip?: (owner: { id: string; email: string }, tripId: string) => void
}

type Failure = Exclude<ApiResult<unknown>, { kind: 'success' }>

const errorMessage = (result: Failure): string => {
  if (result.kind === 'database-waking') return 'The database is waking up. Try again in a moment.'
  if (result.code === 'CONFIRMATION_MISMATCH') return 'The typed name does not match this trip.'
  if (result.code === 'UNREADABLE_TRIP') return 'This trip cannot be read, only deleted or restored.'
  if (result.status === 404) return 'This trip no longer exists.'
  return result.error
}

const isExpired = (result: Failure) => result.kind === 'auth-failure' && result.status === 401

/** Earliest to latest date across all stops. */
const tripDateLabel = (stops: TripStop[]): string => {
  const dates = stops.flatMap((stop) => [stop.startDate, stop.endDate]).filter(Boolean)
  dates.sort()
  return formatDateRange(dates[0] ?? '', dates[dates.length - 1] ?? '')
}

export function AdminTripsPanel({
  selectedUserId,
  onSelectUser,
  onSessionExpired,
  onEditTrip,
}: AdminTripsPanelProps) {
  const [users, setUsers] = useState<AdminUserSummary[] | null>(null)
  const [usersError, setUsersError] = useState('')
  const [usersAttempt, setUsersAttempt] = useState(0)
  // Tagged with the user it belongs to, so another user's list is never shown.
  const [loaded, setLoaded] = useState<
    { userId: string; data?: AdminUserTripsResponse; error?: string } | null
  >(null)
  const [attempt, setAttempt] = useState(0)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const opener = useRef<HTMLButtonElement | null>(null)
  const statusRef = useRef<HTMLParagraphElement>(null)
  const expiredRef = useRef(onSessionExpired)
  useEffect(() => {
    expiredRef.current = onSessionExpired
  })

  useEffect(() => {
    let active = true
    void listAdminUsers().then((result) => {
      if (!active) return
      if (result.kind === 'success') setUsers(result.data.users)
      else if (isExpired(result)) expiredRef.current()
      else setUsersError(errorMessage(result))
    })
    return () => {
      active = false
    }
  }, [usersAttempt])

  useEffect(() => {
    if (!selectedUserId) return
    let active = true
    const load = async () => {
      try {
        const result = await getUserTrips(selectedUserId)
        if (!active) return
        if (result.kind === 'success') setLoaded({ userId: selectedUserId, data: result.data })
        else if (isExpired(result)) expiredRef.current()
        else setLoaded({ userId: selectedUserId, error: errorMessage(result) })
      } catch {
        if (active) setLoaded({ userId: selectedUserId, error: 'Could not load trips.' })
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [selectedUserId, attempt])

  const current = loaded && loaded.userId === selectedUserId ? loaded : null
  const data = current?.data
  const preview = data?.trips.find((entry) => entry.trip.id === previewId)?.trip

  const selectUser = (id: string) => {
    setPreviewId(null)
    setConfirmId(null)
    setRowErrors({})
    setMessage('')
    onSelectUser(id)
  }

  const run = async (
    tripId: string,
    action: () => Promise<ApiResult<unknown>>,
    done: string
  ) => {
    if (busyId) return
    setBusyId(tripId)
    setMessage('')
    setRowErrors((errors) => ({ ...errors, [tripId]: '' }))
    const result = await action()
    setBusyId(null)
    if (result.kind === 'success') {
      setConfirmId(null)
      setMessage(done)
      setAttempt((n) => n + 1)
      // The pressed button is about to leave the list.
      statusRef.current?.focus()
    } else if (isExpired(result)) {
      onSessionExpired()
    } else {
      setRowErrors((errors) => ({ ...errors, [tripId]: errorMessage(result) }))
    }
  }

  const retry = (onClick: () => void, error: string) => (
    <div role="alert" className="admin-error">
      <p>{error}</p>
      <button type="button" className="ghost" onClick={onClick}>
        Retry
      </button>
    </div>
  )

  const deleteButton = (tripId: string) => (
    <button
      type="button"
      className="ghost"
      onClick={(event) => {
        opener.current = event.currentTarget
        setConfirmId(tripId)
      }}
    >
      Delete
    </button>
  )

  /** `confirmName` is what the admin types and what the server compares. */
  const deleteConfirm = (ownerId: string, tripId: string, label: string, confirmName: string) =>
    confirmId === tripId ? (
      <TypedConfirm
        prompt={`Delete ${label}?`}
        expected={confirmName.trim()}
        confirmLabel="Delete trip"
        busy={busyId === tripId}
        onConfirm={() =>
          void run(
            tripId,
            () => deleteUserTrip(ownerId, tripId, confirmName),
            `Deleted ${label}`
          )
        }
        onCancel={() => {
          setConfirmId(null)
          opener.current?.focus()
        }}
      />
    ) : null

  const rowError = (tripId: string) =>
    rowErrors[tripId] ? (
      <p role="alert" className="admin-error">
        {rowErrors[tripId]}
      </p>
    ) : null

  const renderTrips = () => {
    if (!selectedUserId) return <p>Choose a user to see their trips.</p>
    if (current?.error) {
      return retry(() => {
        setLoaded(null)
        setAttempt((n) => n + 1)
      }, current.error)
    }
    if (!data) return <p>Loading trips…</p>
    if (preview) {
      return (
        <>
          <button type="button" className="ghost admin-back" onClick={() => setPreviewId(null)}>
            Back to trips
          </button>
          <AdminTripPreview trip={preview} />
        </>
      )
    }
    const unreadable = data.unreadableTrips ?? []
    return (
      <>
        {data.trips.length === 0 && unreadable.length === 0 ? (
          <p>This user has no trips.</p>
        ) : (
          <ul className="admin-list" aria-label="Trips">
            {data.trips.map(({ trip }) => (
              <li key={trip.id} className="admin-row" aria-label={trip.name}>
                <strong>{trip.name}</strong>
                <p className="admin-muted">
                  {tripDateLabel(trip.stops)} · Stops: {trip.stops.length} · Updated{' '}
                  {new Date(trip.updatedAt).toLocaleDateString()}
                </p>
                <div className="admin-row-line">
                  <button type="button" className="ghost" onClick={() => setPreviewId(trip.id)}>
                    Preview
                  </button>
                  {onEditTrip ? (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => onEditTrip(data.owner, trip.id)}
                    >
                      Edit
                    </button>
                  ) : null}
                  {deleteButton(trip.id)}
                </div>
                {deleteConfirm(data.owner.id, trip.id, trip.name, trip.name)}
                {rowError(trip.id)}
              </li>
            ))}
            {unreadable.map(({ id, name }) => (
              <li key={id} className="admin-row" aria-label="Unreadable trip">
                <strong>Unreadable trip</strong>
                <p className="admin-muted">{name ?? id}</p>
                <div className="admin-row-line">{deleteButton(id)}</div>
                {deleteConfirm(data.owner.id, id, 'unreadable trip', name ?? id)}
                {rowError(id)}
              </li>
            ))}
          </ul>
        )}
        {data.deletedTrips.length > 0 ? (
          <>
            <h3>Deleted trips</h3>
            <ul className="admin-list" aria-label="Deleted trips">
              {data.deletedTrips.map((trip) => (
                <li key={trip.id} className="admin-row" aria-label={trip.name || trip.id}>
                  <strong>{trip.name || trip.id}</strong>
                  <p className="admin-muted">
                    Deleted {new Date(trip.deletedAt).toLocaleString()}
                  </p>
                  <div className="admin-row-line">
                    <button
                      type="button"
                      className="ghost"
                      aria-disabled={busyId === trip.id}
                      onClick={() =>
                        void run(
                          trip.id,
                          () => restoreUserTrip(data.owner.id, trip.id),
                          `Restored ${trip.name || trip.id}`
                        )
                      }
                    >
                      Restore
                    </button>
                  </div>
                  {rowError(trip.id)}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </>
    )
  }

  return (
    <>
      <h2>Trips</h2>
      <p role="status" aria-live="polite" tabIndex={-1} ref={statusRef}>
        {message}
      </p>
      {usersError ? (
        retry(() => {
          setUsersError('')
          setUsersAttempt((n) => n + 1)
        }, usersError)
      ) : users === null ? (
        <p>Loading users…</p>
      ) : (
        <>
          <label className="admin-user-picker">
            User
            <select value={selectedUserId ?? ''} onChange={(e) => selectUser(e.target.value)}>
              <option value="" disabled>
                Select a user
              </option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.email}
                </option>
              ))}
            </select>
          </label>
          {renderTrips()}
        </>
      )}
    </>
  )
}
