import { useEffect, useRef, useState } from 'react'
import { listAdminUsers, listAuditEntries } from '../../services/admin/adminClient'
import type { AdminAuditAction, AdminAuditEntry, AdminUserSummary } from '../../types/api'
import type { ApiResult } from '../../types/auth'

interface AdminAuditPanelProps {
  onSessionExpired: () => void
}

const ACTION_LABELS: Record<AdminAuditAction, string> = {
  list_users: 'Listed users',
  view_trips: 'Viewed trips',
  view_trip: 'Viewed trip',
  edit_trip: 'Edited trip',
  delete_trip: 'Deleted trip',
  restore_trip: 'Restored trip',
  disable_user: 'Disabled user',
  enable_user: 'Enabled user',
  delete_user: 'Deleted user',
  restore_user: 'Restored user',
  purge: 'Purged deleted data',
  list_invites: 'Listed invites',
  revoke_invite: 'Revoked invite',
}

const errorMessage = (result: Exclude<ApiResult<unknown>, { kind: 'success' }>): string =>
  result.kind === 'database-waking'
    ? 'The database is waking up. Try again in a moment.'
    : result.error

export function AdminAuditPanel({ onSessionExpired }: AdminAuditPanelProps) {
  const [users, setUsers] = useState<AdminUserSummary[]>([])
  const [userId, setUserId] = useState('')
  const [entries, setEntries] = useState<AdminAuditEntry[] | null>(null)
  const [nextBefore, setNextBefore] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [attempt, setAttempt] = useState(0)
  /** Bumped on every reload so a late "Load more" response is dropped. */
  const generation = useRef(0)
  const expiredRef = useRef(onSessionExpired)
  useEffect(() => {
    expiredRef.current = onSessionExpired
  })

  useEffect(() => {
    let active = true
    // The filter is optional: if this fails, the list still shows everyone.
    void listAdminUsers().then((result) => {
      if (active && result.kind === 'success') setUsers(result.data.users)
    })
    return () => {
      active = false
    }
  }, [])

  const fail = (result: Exclude<ApiResult<unknown>, { kind: 'success' }>) => {
    if (result.kind === 'auth-failure' && result.status === 401) expiredRef.current()
    else setError(errorMessage(result))
  }
  const failRef = useRef(fail)
  useEffect(() => {
    failRef.current = fail
  })

  useEffect(() => {
    const current = ++generation.current
    void listAuditEntries({ userId: userId || undefined }).then((result) => {
      if (current !== generation.current) return
      if (result.kind !== 'success') return failRef.current(result)
      setEntries(result.data.entries)
      setNextBefore(result.data.nextBefore)
    })
  }, [userId, attempt])

  const reset = () => {
    setEntries(null)
    setNextBefore(null)
    setError('')
    setLoadingMore(false)
  }

  const loadMore = async () => {
    if (!nextBefore || loadingMore) return
    const current = generation.current
    setLoadingMore(true)
    setError('')
    const result = await listAuditEntries({ userId: userId || undefined, before: nextBefore })
    if (current !== generation.current) return
    setLoadingMore(false)
    if (result.kind !== 'success') return fail(result)
    setEntries((list) => [...(list ?? []), ...result.data.entries])
    setNextBefore(result.data.nextBefore)
  }

  return (
    <>
      <h2>Audit log</h2>
      <label className="admin-row-line">
        Filter by user
        <select
          value={userId}
          onChange={(event) => {
            reset()
            setUserId(event.target.value)
          }}
        >
          <option value="">All users</option>
          {users.map((user) => (
            <option key={user.id} value={user.id}>
              {user.email}
            </option>
          ))}
        </select>
      </label>
      {error ? (
        <div role="alert" className="admin-error">
          <p>{error}</p>
          {entries === null ? (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                reset()
                setAttempt((n) => n + 1)
              }}
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : null}
      {entries === null ? (
        error ? null : <p>Loading audit log…</p>
      ) : entries.length === 0 ? (
        <p>No audit entries.</p>
      ) : (
        <ul className="admin-list">
          {entries.map((entry) => (
            <li key={entry.id} className="admin-row">
              <div className="admin-row-line">
                <strong>{ACTION_LABELS[entry.action] ?? entry.action}</strong>
                <time className="admin-muted" dateTime={entry.createdAt}>
                  {new Date(entry.createdAt).toLocaleString()}
                </time>
              </div>
              <p>Admin: {entry.adminEmail}</p>
              {entry.targetEmail ? <p>Target: {entry.targetEmail}</p> : null}
              {entry.tripId ? <p className="admin-muted">Trip: {entry.tripId}</p> : null}
              {entry.detail ? <p className="admin-muted">{entry.detail}</p> : null}
            </li>
          ))}
        </ul>
      )}
      {nextBefore ? (
        <button
          type="button"
          className="ghost"
          aria-disabled={loadingMore}
          onClick={() => void loadMore()}
        >
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      ) : null}
    </>
  )
}
