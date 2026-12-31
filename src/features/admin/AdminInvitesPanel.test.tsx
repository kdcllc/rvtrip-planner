import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const admin = vi.hoisted(() => ({ listInviteCodes: vi.fn(), revokeInviteCode: vi.fn() }))
vi.mock('../../services/admin/adminClient', () => admin)

import { AdminInvitesPanel } from './AdminInvitesPanel'

const mk = (id: string, status: string, over: object = {}) => ({
  id,
  email: `${status}@example.com`,
  createdAt: '2026-01-02T12:00:00Z',
  expiresAt: '2026-02-03T12:00:00Z',
  usedAt: null,
  usedByEmail: null,
  revoked: status === 'revoked',
  status,
  ...over,
})
const ok = (codes: unknown[]) => ({ kind: 'success', data: { codes } })
const codes = [
  mk('aaaa1111', 'pending'),
  mk('bbbb2222', 'used', { usedByEmail: 'joined@example.com' }),
  mk('cccc3333', 'expired'),
  mk('dddd4444', 'revoked'),
]
const row = (name: string) => screen.getByRole('listitem', { name })

const setup = () => {
  const onSessionExpired = vi.fn()
  const user = userEvent.setup()
  const view = render(<AdminInvitesPanel onSessionExpired={onSessionExpired} />)
  return { user, onSessionExpired, ...view }
}

beforeEach(() => {
  vi.resetAllMocks()
  admin.listInviteCodes.mockResolvedValue(ok(codes))
})

describe('AdminInvitesPanel', () => {
  it('lists codes with dates, status and used-by, offering Revoke only when pending', async () => {
    const { container } = setup()
    expect(screen.getByText('Loading invites…')).toBeInTheDocument()
    await screen.findByRole('list')
    for (const status of ['pending', 'used', 'expired', 'revoked']) {
      const item = row(`${status}@example.com`)
      expect(within(item).getByText(status)).toBeInTheDocument()
      expect(item).toHaveTextContent(`Created ${new Date(codes[0].createdAt).toLocaleDateString()}`)
      expect(item).toHaveTextContent(`Expires ${new Date(codes[0].expiresAt).toLocaleDateString()}`)
    }
    expect(row('used@example.com')).toHaveTextContent('Used by joined@example.com')
    expect(screen.getAllByRole('button', { name: 'Revoke' })).toHaveLength(1)
    expect(container.innerHTML).not.toContain('aaaa1111')
  })

  it('confirms inline before revoking; Escape cancels', async () => {
    admin.revokeInviteCode.mockResolvedValue({ kind: 'success', data: { ok: true } })
    const { user } = setup()
    await user.click(await screen.findByRole('button', { name: 'Revoke' }))
    expect(screen.getByRole('group')).toHaveAttribute('data-inline-prompt')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
    expect(admin.revokeInviteCode).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Revoke' }))
    await user.click(screen.getByRole('button', { name: 'Yes, revoke' }))
    expect(admin.revokeInviteCode).toHaveBeenCalledWith('aaaa1111')
    expect(within(row('pending@example.com')).getByText('revoked')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument()
    expect(row('pending@example.com')).toHaveFocus()
  })

  it('shows a revoke error inline', async () => {
    admin.revokeInviteCode.mockResolvedValue({ kind: 'error', error: 'nope' })
    const { user } = setup()
    await user.click(await screen.findByRole('button', { name: 'Revoke' }))
    await user.click(screen.getByRole('button', { name: 'Yes, revoke' }))
    expect(within(row('pending@example.com')).getByRole('alert')).toHaveTextContent('nope')
  })

  it('shows the empty state', async () => {
    admin.listInviteCodes.mockResolvedValue(ok([]))
    setup()
    expect(await screen.findByText('No invites yet.')).toBeInTheDocument()
  })

  it('shows a load error and retries', async () => {
    admin.listInviteCodes.mockResolvedValueOnce({ kind: 'error', error: 'boom' })
    const { user } = setup()
    expect(await screen.findByRole('alert')).toHaveTextContent('boom')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('list')).toBeInTheDocument()
  })

  it('calls onSessionExpired on 401', async () => {
    admin.listInviteCodes.mockResolvedValue({ kind: 'auth-failure', status: 401, error: 'x' })
    const { onSessionExpired } = setup()
    await vi.waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1))
  })

  it('locks every revoke while one is in flight and keeps the other prompt open', async () => {
    admin.listInviteCodes.mockResolvedValue(ok([codes[0], mk('eeee5555', 'pending', { email: 'b@example.com' })]))
    let finish: (value: unknown) => void = () => {}
    admin.revokeInviteCode.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const { user } = setup()
    const revoke = (name: string) => within(row(name)).getByRole('button', { name: 'Revoke' })
    await screen.findByRole('list')
    await user.click(revoke('pending@example.com'))
    await user.click(screen.getByRole('button', { name: 'Yes, revoke' }))
    await user.click(revoke('b@example.com'))
    const other = screen.getByRole('button', { name: 'Yes, revoke' })
    expect(other).toHaveAttribute('aria-disabled', 'true')
    await act(async () => finish({ kind: 'success', data: { ok: true } }))
    expect(screen.getByRole('group', { name: 'Confirm revoke for b@example.com' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(other).toHaveAttribute('aria-disabled', 'false')
  })

  it('calls onSessionExpired when a revoke returns 401', async () => {
    admin.revokeInviteCode.mockResolvedValue({ kind: 'auth-failure', status: 401, error: 'x' })
    const { user, onSessionExpired } = setup()
    await user.click(await screen.findByRole('button', { name: 'Revoke' }))
    await user.click(screen.getByRole('button', { name: 'Yes, revoke' }))
    expect(onSessionExpired).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
