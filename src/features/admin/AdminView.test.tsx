import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AdminView } from './AdminView'
import { listAdminUsers } from '../../services/admin/adminClient'

vi.mock('../../services/admin/adminClient', () => ({
  listAdminUsers: vi.fn(),
  listAuditEntries: vi.fn(),
}))
vi.mock('./AccessRequestsPanel', () => ({
  AccessRequestsPanel: () => <div data-testid="access-panel" />,
}))

const user = {
  id: 'u2',
  email: 'dana@example.com',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastLoginAt: null,
  tripCount: 1,
  isAdmin: false,
  isProtected: false,
  status: 'active' as const,
  deletedAt: null,
}

const setup = () => {
  const onBack = vi.fn()
  render(
    <AdminView currentUser={{ email: 'admin@example.com' }} onBack={onBack} onSessionExpired={vi.fn()} />
  )
  return { onBack, nav: screen.getByRole('navigation', { name: 'Admin' }) }
}

beforeEach(() => {
  vi.mocked(listAdminUsers).mockResolvedValue({
    kind: 'success',
    status: 200,
    data: { users: [user] },
  })
})

describe('AdminView', () => {
  it('starts on Users and switches sections from the side menu', async () => {
    const { nav } = setup()
    expect(within(nav).getByRole('button', { name: 'Users' })).toHaveAttribute('aria-current', 'page')
    await userEvent.click(within(nav).getByRole('button', { name: 'Access requests' }))
    expect(screen.getByTestId('access-panel')).toBeInTheDocument()
    expect(within(nav).getByRole('button', { name: 'Access requests' })).toHaveAttribute(
      'aria-current',
      'page'
    )
  })

  it('hands a user over to the Trips section', async () => {
    const { nav } = setup()
    await userEvent.click(await screen.findByRole('button', { name: 'View trips' }))
    expect(screen.getByRole('heading', { name: 'Trips' })).toBeInTheDocument()
    expect(within(nav).getByRole('button', { name: 'Trips' })).toHaveAttribute('aria-current', 'page')
  })

  it('returns on Back and on Escape', async () => {
    const { onBack } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Back to planner' }))
    await userEvent.keyboard('{Escape}')
    expect(onBack).toHaveBeenCalledTimes(2)
  })

  it('leaves Escape to an open inline prompt', async () => {
    const { onBack } = setup()
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    await userEvent.click(screen.getByRole('heading', { name: 'Users' }))
    await userEvent.keyboard('{Escape}')
    expect(onBack).not.toHaveBeenCalled()
  })
})
