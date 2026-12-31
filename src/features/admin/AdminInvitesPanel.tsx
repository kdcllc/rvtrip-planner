import { useEffect, useRef, useState } from 'react'
import { listInviteCodes, revokeInviteCode } from '../../services/admin/adminClient'
import type { ApiResult } from '../../types/auth'

export interface AdminInvitesPanelProps {
  onSessionExpired: () => void
}

type ListData = Extract<Awaited<ReturnType<typeof listInviteCodes>>, { kind: 'success' }>['data']
type InviteCode = ListData['codes'][number]

const errorMessage = (result: Exclude<ApiResult<unknown>, { kind: 'success' }>): string =>
  result.kind === 'database-waking'
    ? 'The database is waking up. Try again in a moment.'
    : result.error

const formatDate = (iso: string): string => new Date(iso).toLocaleDateString()

export function AdminInvitesPanel({ onSessionExpired }: AdminInvitesPanelProps) {
  const [codes, setCodes] = useState<InviteCode[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const confirmRef = useRef(confirmId)
  useEffect(() => {
    confirmRef.current = confirmId
  })
  const rows = useRef(new Map<string, HTMLLIElement>())
  const expiredRef = useRef(onSessionExpired)
  useEffect(() => {
    expiredRef.current = onSessionExpired
  })

  useEffect(() => {
    let active = true
    void listInviteCodes().then((result) => {
      if (!active) return
      if (result.kind === 'success') setCodes(result.data.codes)
      else if (result.kind === 'auth-failure' && result.status === 401) expiredRef.current()
      else setLoadError(errorMessage(result))
    })
    return () => {
      active = false
    }
  }, [attempt])

  const cancel = (id: string) => {
    setConfirmId(null)
    rows.current.get(id)?.focus()
  }

  const revoke = async (code: InviteCode) => {
    if (busyId) return
    setBusyId(code.id)
    setMessage('')
    setRowErrors((current) => ({ ...current, [code.id]: '' }))
    const result = await revokeInviteCode(code.id)
    setBusyId(null)
    // Another row's prompt may have been opened meanwhile: leave it, and its focus, alone.
    if (confirmRef.current === code.id || confirmRef.current === null) {
      setConfirmId(null)
      // The pressed button is removed with the prompt.
      rows.current.get(code.id)?.focus()
    }
    if (result.kind === 'success') {
      setCodes(
        (current) =>
          current?.map((c) =>
            c.id === code.id ? { ...c, revoked: true, status: 'revoked' as const } : c
          ) ?? null
      )
      setMessage(`Revoked invite for ${code.email ?? 'no email'}`)
    } else if (result.kind === 'auth-failure' && result.status === 401) {
      expiredRef.current()
    } else {
      setRowErrors((current) => ({ ...current, [code.id]: errorMessage(result) }))
    }
  }

  return (
    <>
      <h2>Invites</h2>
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
      ) : codes === null ? (
        <p>Loading invites…</p>
      ) : codes.length === 0 ? (
        <p>No invites yet.</p>
      ) : (
        <ul className="admin-list">
          {codes.map((code) => {
            const who = code.email ?? 'No email'
            return (
              <li
                key={code.id}
                className="admin-row"
                aria-label={who}
                tabIndex={-1}
                ref={(node) => {
                  if (node) rows.current.set(code.id, node)
                  else rows.current.delete(code.id)
                }}
              >
                <div className="admin-row-line">
                  <strong>{who}</strong>
                  <span className="admin-badge">{code.status}</span>
                </div>
                <p className="admin-muted">
                  Created {formatDate(code.createdAt)} · Expires {formatDate(code.expiresAt)}
                  {code.usedByEmail ? ` · Used by ${code.usedByEmail}` : ''}
                </p>
                {code.status !== 'pending' ? null : confirmId === code.id ? (
                  <div
                    className="admin-row-line"
                    role="group"
                    aria-label={`Confirm revoke for ${who}`}
                    data-inline-prompt=""
                    onKeyDown={(event) => {
                      if (event.key !== 'Escape') return
                      event.preventDefault()
                      cancel(code.id)
                    }}
                  >
                    <span>Revoke this invite?</span>
                    <button
                      type="button"
                      className="ghost"
                      aria-disabled={busyId !== null}
                      onClick={() => void revoke(code)}
                    >
                      {busyId === code.id ? 'Revoking…' : 'Yes, revoke'}
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      autoFocus
                      onClick={() => cancel(code.id)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="admin-row-line">
                    <button type="button" className="ghost" onClick={() => setConfirmId(code.id)}>
                      Revoke
                    </button>
                  </div>
                )}
                {rowErrors[code.id] ? (
                  <p role="alert" className="admin-error">
                    {rowErrors[code.id]}
                  </p>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
