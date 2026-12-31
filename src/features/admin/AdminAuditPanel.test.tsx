import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AdminAuditPanel } from './AdminAuditPanel'
import * as client from '../../services/admin/adminClient'
import type { AdminAuditEntry } from '../../types/api'

vi.mock('../../services/admin/adminClient', () => ({
  listAdminUsers: vi.fn(),
  listAuditEntries: vi.fn(),
}))

const entry = (id: string, detail: string): AdminAuditEntry => ({
  id,
  adminEmail: 'admin@example.com',
  targetUserId: 'u2',
  targetEmail: 'dana@example.com',
  tripId: 't1',
  action: 'edit_trip',
  detail,
  createdAt: '2026-03-01T00:00:00.000Z',
})
const ok = <T,>(data: T) => ({ kind: 'success' as const, status: 200, data })
const page = (entries: AdminAuditEntry[], nextBefore: string | null = null) =>
  ok({ entries, nextBefore })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(client.listAdminUsers).mockResolvedValue(
    ok({ users: [{ id: 'u2', email: 'dana@example.com' } as never] })
  )
})

describe('AdminAuditPanel', () => {
  it('pages with nextBefore, keeping newest first', async () => {
    vi.mocked(client.listAuditEntries)
      .mockResolvedValueOnce(page([entry('1', 'first')], '2026-02-01T00:00:00.000Z'))
      .mockResolvedValueOnce(page([entry('2', 'older')]))
    render(<AdminAuditPanel onSessionExpired={vi.fn()} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    expect(client.listAuditEntries).toHaveBeenLastCalledWith({
      userId: undefined,
      before: '2026-02-01T00:00:00.000Z',
    })
    const rows = screen.getAllByRole('listitem')
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('first'),
      expect.stringContaining('older'),
    ])
    expect(rows[0]).toHaveTextContent('Edited trip')
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })

  it('reloads when filtered by user', async () => {
    vi.mocked(client.listAuditEntries)
      .mockResolvedValueOnce(page([entry('1', 'first')]))
      .mockResolvedValueOnce(page([]))
    render(<AdminAuditPanel onSessionExpired={vi.fn()} />)
    await screen.findByRole('option', { name: 'dana@example.com' })
    await userEvent.selectOptions(screen.getByLabelText('Filter by user'), 'u2')
    expect(await screen.findByText('No audit entries.')).toBeInTheDocument()
    expect(client.listAuditEntries).toHaveBeenLastCalledWith({ userId: 'u2' })
  })

  it('shows an error with Retry, and reports an expired session', async () => {
    const onSessionExpired = vi.fn()
    vi.mocked(client.listAuditEntries)
      .mockResolvedValueOnce({ kind: 'error', status: 500, error: 'boom' })
      .mockResolvedValueOnce({ kind: 'auth-failure', status: 401, error: 'x' })
    render(<AdminAuditPanel onSessionExpired={onSessionExpired} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('boom')
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await vi.waitFor(() => expect(onSessionExpired).toHaveBeenCalled())
  })
})
