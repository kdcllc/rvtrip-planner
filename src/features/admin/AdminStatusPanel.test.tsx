import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const admin = vi.hoisted(() => ({ getSystemStatus: vi.fn(), sendTestEmail: vi.fn() }))
vi.mock('../../services/admin/adminClient', () => admin)

import { AdminStatusPanel } from './AdminStatusPanel'

const status = (database: 'ok' | 'unavailable' = 'ok') => ({
  kind: 'success',
  data: {
    serverTime: '2026-03-01T12:00:00Z',
    database,
    email: { configured: database === 'ok' },
    fuelPrices: {
      configured: true,
      series:
        database === 'ok'
          ? [
              { area: 'US', product: 'diesel', latestWeek: '2026-02-23', fetchedAt: '2026-02-24T00:00:00Z', stale: false },
              { area: 'CA', product: 'regular', latestWeek: null, fetchedAt: null, stale: true },
            ]
          : [],
    },
  },
})

const setup = () => {
  const onSessionExpired = vi.fn()
  const user = userEvent.setup()
  render(<AdminStatusPanel onSessionExpired={onSessionExpired} />)
  return { user, onSessionExpired }
}

beforeEach(() => {
  vi.resetAllMocks()
  admin.getSystemStatus.mockResolvedValue(status())
})

describe('AdminStatusPanel', () => {
  it('shows version, server time, database, email and fuel series with stale badge', async () => {
    setup()
    expect(await screen.findByText('Database: OK')).toBeInTheDocument()
    expect(screen.getByText(/App version: v0\.0\.0-test/)).toBeInTheDocument()
    expect(screen.getByText(`Server time: ${new Date('2026-03-01T12:00:00Z').toLocaleString()}`)).toBeInTheDocument()
    expect(screen.getByText('Email configured: Yes')).toBeInTheDocument()
    const fresh = screen.getByRole('listitem', { name: 'US diesel' })
    expect(fresh).toHaveTextContent('Latest week: 2026-02-23')
    expect(fresh).toHaveTextContent(new Date('2026-02-24T00:00:00Z').toLocaleString())
    expect(within(fresh).queryByText('stale')).not.toBeInTheDocument()
    const old = screen.getByRole('listitem', { name: 'CA regular' })
    expect(within(old).getByText('stale')).toBeInTheDocument()
  })

  it('shows an unavailable database after Refresh', async () => {
    const { user } = setup()
    await screen.findByText('Database: OK')
    admin.getSystemStatus.mockResolvedValue(status('unavailable'))
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('Database: Unavailable')).toBeInTheDocument()
    expect(screen.getByText('Email configured: No')).toBeInTheDocument()
    expect(screen.getByText('No fuel price data.')).toBeInTheDocument()
    expect(admin.getSystemStatus).toHaveBeenCalledTimes(2)
  })

  it('shows a load error and calls onSessionExpired on 401', async () => {
    admin.getSystemStatus.mockResolvedValueOnce({ kind: 'error', error: 'boom' })
    admin.getSystemStatus.mockResolvedValueOnce({ kind: 'auth-failure', status: 401, error: 'x' })
    const { user, onSessionExpired } = setup()
    expect(await screen.findByRole('alert')).toHaveTextContent('boom')
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    await vi.waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1))
  })

  it('sends a test email once while pending and shows the result', async () => {
    let resolve!: (v: unknown) => void
    admin.sendTestEmail.mockReturnValue(new Promise((r) => (resolve = r)))
    const { user } = setup()
    await user.click(screen.getByRole('button', { name: 'Send test email' }))
    const busy = screen.getByRole('button', { name: 'Sending…' })
    expect(busy).toHaveAttribute('aria-disabled', 'true')
    await user.click(busy)
    expect(busy).toHaveFocus()
    resolve({ kind: 'sent', sentTo: 'a@b.co', sender: 's@x.dev' })
    const idle = await screen.findByRole('button', { name: 'Send test email' })
    expect(idle).toHaveAttribute('aria-disabled', 'false')
    expect(idle).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('Test email sent to a@b.co from s@x.dev.')
    expect(admin.sendTestEmail).toHaveBeenCalledTimes(1)
  })

  it.each([
    [{ kind: 'rate-limited', retryAfterSeconds: 60 }, 'Try again in about a minute'],
    [{ kind: 'email-failed', message: 'smtp down' }, 'Test email failed: smtp down'],
  ])('shows the test email error inline (%o)', async (result, text) => {
    admin.sendTestEmail.mockResolvedValue(result)
    const { user } = setup()
    await user.click(screen.getByRole('button', { name: 'Send test email' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
  })

  it('moves focus to the test email error when sending fails', async () => {
    admin.sendTestEmail.mockResolvedValue({ kind: 'error', message: 'smtp down' })
    const { user } = setup()
    await user.click(screen.getByRole('button', { name: 'Send test email' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('smtp down')
    expect(alert).toHaveFocus()
  })

  it('calls onSessionExpired when the test email session has expired', async () => {
    admin.sendTestEmail.mockResolvedValue({ kind: 'session-expired' })
    const { user, onSessionExpired } = setup()
    await user.click(screen.getByRole('button', { name: 'Send test email' }))
    await vi.waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1))
  })
})
