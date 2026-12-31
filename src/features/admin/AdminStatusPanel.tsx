import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { APP_VERSION, formatVersionLabel } from '../../config/version'
import { getSystemStatus, sendTestEmail } from '../../services/admin/adminClient'

export interface AdminStatusPanelProps {
  onSessionExpired: () => void
}

type SystemStatus = Extract<Awaited<ReturnType<typeof getSystemStatus>>, { kind: 'success' }>['data']

const WAKING = 'The database is waking up. Try again in a moment.'
const ADMINS_ONLY = 'Admins only. Your account does not have access to this panel.'

const formatDateTime = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleString() : 'never'

export function AdminStatusPanel({ onSessionExpired }: AdminStatusPanelProps) {
  const [status, setStatus] = useState<SystemStatus | null>(null)
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [sending, setSending] = useState(false)
  const [info, setInfo] = useState('')
  const [emailError, setEmailError] = useState('')
  const emailErrorRef = useRef<HTMLParagraphElement>(null)
  const expiredRef = useRef(onSessionExpired)
  useEffect(() => {
    expiredRef.current = onSessionExpired
  })

  useEffect(() => {
    let active = true
    void getSystemStatus().then((result) => {
      if (!active) return
      setLoading(false)
      if (result.kind === 'success') {
        setStatus(result.data)
        setLoadError('')
      } else if (result.kind === 'auth-failure' && result.status === 401) expiredRef.current()
      else setLoadError(result.kind === 'database-waking' ? WAKING : result.error)
    })
    return () => {
      active = false
    }
  }, [attempt])

  const refresh = () => {
    if (loading) return
    setLoading(true)
    setAttempt((n) => n + 1)
  }

  const fail = (message: string) => {
    flushSync(() => setEmailError(message))
    emailErrorRef.current?.focus()
  }

  const send = async () => {
    if (sending) return
    setSending(true)
    setInfo('')
    setEmailError('')
    const result = await sendTestEmail()
    setSending(false)
    switch (result.kind) {
      case 'sent':
        setInfo(`Test email sent to ${result.sentTo} from ${result.sender}.`)
        break
      case 'rate-limited':
        setEmailError('A test email was just sent. Try again in about a minute.')
        break
      case 'email-failed':
        fail(`Test email failed: ${result.message}`)
        break
      case 'session-expired':
        expiredRef.current()
        break
      case 'forbidden':
        fail(ADMINS_ONLY)
        break
      case 'database-waking':
        fail(WAKING)
        break
      default:
        fail(result.message)
    }
  }

  return (
    <>
      <h2>System status</h2>
      <div className="admin-row-line">
        <button type="button" className="ghost" aria-disabled={loading} onClick={refresh}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      {loadError ? (
        <p role="alert" className="admin-error">
          {loadError}
        </p>
      ) : null}
      <div className="admin-row">
        <p>App version: {formatVersionLabel(APP_VERSION)}</p>
        {status ? (
          <>
            <p>Server time: {formatDateTime(status.serverTime)}</p>
            <p>Database: {status.database === 'ok' ? 'OK' : 'Unavailable'}</p>
            <p>Email configured: {status.email.configured ? 'Yes' : 'No'}</p>
          </>
        ) : loadError ? null : (
          <p>Loading status…</p>
        )}
      </div>
      {status ? (
        <>
          <h3>Fuel prices</h3>
          {!status.fuelPrices.configured ? <p>Fuel price source is not configured.</p> : null}
          {status.fuelPrices.series.length === 0 ? (
            <p>No fuel price data.</p>
          ) : (
            <ul className="admin-list">
              {status.fuelPrices.series.map((series) => (
                <li
                  key={`${series.area}-${series.product}`}
                  className="admin-row"
                  aria-label={`${series.area} ${series.product}`}
                >
                  <div className="admin-row-line">
                    <strong>
                      {series.area} · {series.product}
                    </strong>
                    {series.stale ? <span className="admin-badge">stale</span> : null}
                  </div>
                  <p className="admin-muted">
                    Latest week: {series.latestWeek ?? 'none'} · Fetched:{' '}
                    {formatDateTime(series.fetchedAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
      <h3>Email delivery</h3>
      <p className="admin-muted">Sends a test email to your own address.</p>
      <div className="admin-row-line">
        <button type="button" className="ghost" aria-disabled={sending} onClick={() => void send()}>
          {sending ? 'Sending…' : 'Send test email'}
        </button>
      </div>
      <p role="status" aria-live="polite">
        {info}
      </p>
      {emailError ? (
        <p ref={emailErrorRef} tabIndex={-1} role="alert" className="admin-error">
          {emailError}
        </p>
      ) : null}
    </>
  )
}
