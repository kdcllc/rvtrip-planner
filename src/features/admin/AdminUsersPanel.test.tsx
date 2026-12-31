import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AdminUsersPanel } from './AdminUsersPanel'
import * as client from '../../services/admin/adminClient'
import type { AdminUserSummary } from '../../types/api'

vi.mock('../../services/admin/adminClient', () => ({
  listAdminUsers: vi.fn(),
  disableUser: vi.fn(),
  enableUser: vi.fn(),
  deleteUser: vi.fn(),
  restoreUser: vi.fn(),
}))

const make = (over: Partial<AdminUserSummary>): AdminUserSummary => ({
  id: 'u2',
  email: 'dana@example.com',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastLoginAt: '2026-02-01T00:00:00.000Z',
  tripCount: 3,
  isAdmin: false,
  isProtected: false,
  status: 'active',
  deletedAt: null,
  ...over,
})
const ok = <T,>(data: T) => ({ kind: 'success' as const, status: 200, data })
const onSessionExpired = vi.fn()
const onViewTrips = vi.fn()

const setup = async (users = [make({})]) => {
  vi.mocked(client.listAdminUsers).mockResolvedValue(ok({ users }))
  render(<AdminUsersPanel onSessionExpired={onSessionExpired} onViewTrips={onViewTrips} />)
  return within(await screen.findByRole('listitem', { name: users[0].email }))
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('AdminUsersPanel', () => {
  it('lists a user and hands off View trips', async () => {
    const row = await setup()
    expect(row.getByText('active')).toBeInTheDocument()
    expect(row.getByText(/Trips: 3/)).toBeInTheDocument()
    await userEvent.click(row.getByRole('button', { name: 'View trips' }))
    expect(onViewTrips).toHaveBeenCalledWith('u2')
  })

  it('offers no Disable or Delete for a protected user', async () => {
    const row = await setup([make({ isProtected: true, isAdmin: true })])
    expect(row.getByText('Protected')).toBeInTheDocument()
    expect(row.queryByRole('button', { name: 'Disable' })).not.toBeInTheDocument()
    expect(row.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  it('disables, then enables, updating the row from the response', async () => {
    vi.mocked(client.disableUser).mockResolvedValue(ok(make({ status: 'disabled' })))
    vi.mocked(client.enableUser).mockResolvedValue(ok(make({})))
    const row = await setup()
    await userEvent.click(row.getByRole('button', { name: 'Disable' }))
    expect(screen.getByRole('status')).toHaveTextContent('Disabled dana@example.com')
    await userEvent.click(row.getByRole('button', { name: 'Enable' }))
    expect(client.enableUser).toHaveBeenCalledWith('u2')
    expect(row.getByText('active')).toBeInTheDocument()
  })

  it('deletes only after the email is typed, then restores', async () => {
    vi.mocked(client.deleteUser).mockResolvedValue(ok(make({ status: 'deleted' })))
    vi.mocked(client.restoreUser).mockResolvedValue(ok(make({})))
    const row = await setup()
    await userEvent.click(row.getByRole('button', { name: 'Delete' }))
    await userEvent.click(row.getByRole('button', { name: 'Delete account' }))
    expect(client.deleteUser).not.toHaveBeenCalled()
    await userEvent.type(row.getByRole('textbox'), 'DANA@example.com{Enter}')
    expect(client.deleteUser).toHaveBeenCalledWith('u2', 'dana@example.com')
    await userEvent.click(await row.findByRole('button', { name: 'Restore' }))
    expect(client.restoreUser).toHaveBeenCalledWith('u2')
  })

  it.each([
    ['PROTECTED_ACCOUNT', 403, /protected/i],
    ['CONFIRMATION_MISMATCH', 400, /does not match/i],
  ])('shows %s inline', async (code, status, text) => {
    vi.mocked(client.disableUser).mockResolvedValue({
      kind: status === 403 ? 'auth-failure' : 'validation-failure',
      status,
      error: 'x',
      code,
    })
    const row = await setup()
    await userEvent.click(row.getByRole('button', { name: 'Disable' }))
    expect(row.getByRole('alert')).toHaveTextContent(text)
    expect(onSessionExpired).not.toHaveBeenCalled()
  })

  it('reports an expired session', async () => {
    vi.mocked(client.disableUser).mockResolvedValue({ kind: 'auth-failure', status: 401, error: 'x' })
    const row = await setup()
    await userEvent.click(row.getByRole('button', { name: 'Disable' }))
    expect(onSessionExpired).toHaveBeenCalled()
  })

  it('shows loading, an error with Retry, then the empty state', async () => {
    vi.mocked(client.listAdminUsers)
      .mockResolvedValueOnce({ kind: 'error', status: 500, error: 'boom' })
      .mockResolvedValueOnce(ok({ users: [] }))
    render(<AdminUsersPanel onSessionExpired={onSessionExpired} onViewTrips={onViewTrips} />)
    expect(screen.getByText('Loading users…')).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent('boom')
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('No users yet.')).toBeInTheDocument()
  })
})
