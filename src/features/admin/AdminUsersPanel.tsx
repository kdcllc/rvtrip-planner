import { useEffect, useRef, useState } from 'react'
import { TypedConfirm } from '../../components/common/TypedConfirm'
import {
  deleteUser,
  disableUser,
  enableUser,
  listAdminUsers,
  restoreUser,
} from '../../services/admin/adminClient'
import type { AdminUserSummary } from '../../types/api'
import type { ApiResult } from '../../types/auth'

interface AdminUsersPanelProps {
  onSessionExpired: () => void
  onViewTrips: (userId: string) => void
}

const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
]

const relativeTime = (iso: string): string => {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000
  const unit = UNITS.find(([, size]) => Math.abs(seconds) >= size)
  return unit ? RELATIVE.format(Math.round(seconds / unit[1]), unit[0]) : 'just now'
}

const errorMessage = (result: Exclude<ApiResult<unknown>, { kind: 'success' }>): string => {
  if (result.kind === 'database-waking') return 'The database is waking up. Try again in a moment.'
  if (result.code === 'PROTECTED_ACCOUNT') return 'This account is protected and cannot be changed.'
  if (result.code === 'CONFIRMATION_MISMATCH') return 'The typed email does not match this account.'
  return result.error
}

export function AdminUsersPanel({ onSessionExpired, onViewTrips }: AdminUsersPanelProps) {
  const [users, setUsers] = useState<AdminUserSummary[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const deleteOpener = useRef<HTMLButtonElement | null>(null)
  const rows = useRef(new Map<string, HTMLLIElement>())
  const expiredRef = useRef(onSessionExpired)
  useEffect(() => {
    expiredRef.current = onSessionExpired
  })

  useEffect(() => {
    let active = true
    void listAdminUsers().then((result) => {
      if (!active) return
      if (result.kind === 'success') setUsers(result.data.users)
      else if (result.kind === 'auth-failure' && result.status === 401) expiredRef.current()
      else setLoadError(errorMessage(result))
    })
    return () => {
      active = false
    }
  }, [attempt])

  const run = async (
    user: AdminUserSummary,
    action: () => Promise<ApiResult<AdminUserSummary>>,
    done: string
  ) => {
    if (busyId) return
    setBusyId(user.id)
    setMessage('')
    setRowErrors((current) => ({ ...current, [user.id]: '' }))
    const result = await action()
    setBusyId(null)
    if (result.kind === 'success') {
      setUsers((current) => current?.map((u) => (u.id === user.id ? result.data : u)) ?? null)
      setConfirmId(null)
      setMessage(`${done} ${user.email}`)
      // The pressed button may be gone after the update.
      rows.current.get(user.id)?.focus()
    } else if (result.kind === 'auth-failure' && result.status === 401) {
      onSessionExpired()
    } else {
      setRowErrors((current) => ({ ...current, [user.id]: errorMessage(result) }))
    }
  }

  return (
    <>
      <h2>Users</h2>
      <p role="status" aria-live="polite">
        {message}
      </p>
      {loadError ? (
        <div role="alert" className="admin-error">
          <p>{loadError}</p>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setLoadError('')
              setAttempt((n) => n + 1)
            }}
          >
            Retry
          </button>
        </div>
      ) : users === null ? (
        <p>Loading users…</p>
      ) : users.length === 0 ? (
        <p>No users yet.</p>
      ) : (
        <ul className="admin-list">
          {users.map((user) => (
            <li
              key={user.id}
              className="admin-row"
              aria-label={user.email}
              tabIndex={-1}
              ref={(node) => {
                if (node) rows.current.set(user.id, node)
                else rows.current.delete(user.id)
              }}
            >
              <div className="admin-row-line">
                <strong>{user.email}</strong>
                <span className="admin-badge">{user.status}</span>
                {user.isAdmin ? <span className="admin-badge">Admin</span> : null}
                {user.isProtected ? <span className="admin-badge">Protected</span> : null}
              </div>
              <p className="admin-muted">
                Created {new Date(user.createdAt).toLocaleDateString()} · Last login{' '}
                {user.lastLoginAt ? (
                  <time
                    dateTime={user.lastLoginAt}
                    title={new Date(user.lastLoginAt).toLocaleString()}
                  >
                    {relativeTime(user.lastLoginAt)}
                  </time>
                ) : (
                  'never'
                )}{' '}
                · Trips: {user.tripCount}
              </p>
              <div className="admin-row-line">
                <button type="button" className="ghost" onClick={() => onViewTrips(user.id)}>
                  View trips
                </button>
                {user.status === 'deleted' ? (
                  <button
                    type="button"
                    className="ghost"
                    aria-disabled={busyId === user.id}
                    onClick={() => void run(user, () => restoreUser(user.id), 'Restored')}
                  >
                    Restore
                  </button>
                ) : user.isProtected ? null : (
                  <>
                    <button
                      type="button"
                      className="ghost"
                      aria-disabled={busyId === user.id}
                      onClick={() =>
                        void (user.status === 'disabled'
                          ? run(user, () => enableUser(user.id), 'Enabled')
                          : run(user, () => disableUser(user.id), 'Disabled'))
                      }
                    >
                      {user.status === 'disabled' ? 'Enable' : 'Disable'}
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={(event) => {
                        deleteOpener.current = event.currentTarget
                        setConfirmId(user.id)
                      }}
                    >
                      Delete
                    </button>
                  </>
                )}
              </div>
              {confirmId === user.id ? (
                <TypedConfirm
                  prompt={`Delete ${user.email}?`}
                  expected={user.email}
                  caseInsensitive
                  confirmLabel="Delete account"
                  busy={busyId === user.id}
                  onConfirm={() => void run(user, () => deleteUser(user.id, user.email), 'Deleted')}
                  onCancel={() => {
                    setConfirmId(null)
                    deleteOpener.current?.focus()
                  }}
                />
              ) : null}
              {rowErrors[user.id] ? (
                <p role="alert" className="admin-error">
                  {rowErrors[user.id]}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
