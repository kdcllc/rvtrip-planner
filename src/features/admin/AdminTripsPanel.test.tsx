import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as client from '../../services/admin/adminClient'
import { AdminTripsPanel } from './AdminTripsPanel'

vi.mock('../../services/admin/adminClient', () => ({
  listAdminUsers: vi.fn(),
  getUserTrips: vi.fn(),
  deleteUserTrip: vi.fn(),
  restoreUserTrip: vi.fn(),
}))

const owner = { id: 'u1', email: 'a@x.test' }
const trip = { id: 't1', name: 'Moab Loop', stops: [], createdAt: '2026-01-01', updatedAt: '2026-01-02' }
const ok = (data: unknown) => ({ kind: 'success', data }) as never

const onSessionExpired = vi.fn()
const onEditTrip = vi.fn()

const click = (element: HTMLElement) =>
  act(async () => {
    fireEvent.click(element)
  })
const button = (name: string) => screen.getByRole('button', { name })

const renderPanel = () =>
  act(async () => {
    render(
      <AdminTripsPanel
        selectedUserId="u1"
        onSelectUser={vi.fn()}
        onSessionExpired={onSessionExpired}
        onEditTrip={onEditTrip}
      />
    )
  })

const confirmDelete = async (typed: string) => {
  await click(button('Delete'))
  fireEvent.change(screen.getByLabelText(/to confirm/), { target: { value: typed } })
  await click(button('Delete trip'))
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(client.listAdminUsers).mockResolvedValue(ok({ users: [owner] }))
  vi.mocked(client.getUserTrips).mockResolvedValue(
    ok({
      owner,
      trips: [{ trip, version: 1 }],
      deletedTrips: [{ id: 't2', name: 'Old Trip', deletedAt: '2026-01-03T00:00:00Z' }],
      currentTripId: null,
    })
  )
  vi.mocked(client.deleteUserTrip).mockResolvedValue(ok({ ok: true }))
  vi.mocked(client.restoreUserTrip).mockResolvedValue(ok({ ok: true }))
})

describe('AdminTripsPanel', () => {
  it('lists the selected user, their trips and deleted trips, and opens Edit', async () => {
    await renderPanel()
    expect(screen.getByLabelText<HTMLSelectElement>('User').value).toBe('u1')
    expect(within(screen.getByRole('list', { name: 'Trips' })).getByText(/Stops: 0/)).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Deleted trips' })).getByText('Old Trip')).toBeTruthy()
    await click(button('Edit'))
    expect(onEditTrip).toHaveBeenCalledWith(owner, 't1')
  })

  it('previews a trip and returns to the list', async () => {
    await renderPanel()
    await click(button('Preview'))
    expect(screen.getByRole('region', { name: 'Preview of Moab Loop' })).toBeTruthy()
    await click(button('Back to trips'))
    expect(screen.getByRole('list', { name: 'Trips' })).toBeTruthy()
  })

  it('deletes only after the exact, case-sensitive name is typed', async () => {
    await renderPanel()
    await confirmDelete('moab loop')
    expect(client.deleteUserTrip).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText(/to confirm/), { target: { value: 'Moab Loop' } })
    await click(button('Delete trip'))
    expect(client.deleteUserTrip).toHaveBeenCalledWith('u1', 't1', 'Moab Loop')
    expect(client.getUserTrips).toHaveBeenCalledTimes(2)
  })

  it.each([
    [{ kind: 'error', status: 400, code: 'CONFIRMATION_MISMATCH', error: 'x' }, /does not match/],
    [{ kind: 'error', status: 404, error: 'x' }, /no longer exists/],
  ])('shows a delete failure inline (%#)', async (failure, text) => {
    vi.mocked(client.deleteUserTrip).mockResolvedValue(failure as never)
    await renderPanel()
    await confirmDelete('Moab Loop')
    expect(screen.getByRole('alert').textContent).toMatch(text)
  })

  it('reports an expired session', async () => {
    vi.mocked(client.deleteUserTrip).mockResolvedValue({ kind: 'auth-failure', status: 401, error: 'x' } as never)
    await renderPanel()
    await confirmDelete('Moab Loop')
    expect(onSessionExpired).toHaveBeenCalled()
  })

  it('restores a deleted trip', async () => {
    await renderPanel()
    await click(button('Restore'))
    expect(client.restoreUserTrip).toHaveBeenCalledWith('u1', 't2')
  })

  it('shows a load error with Retry', async () => {
    vi.mocked(client.getUserTrips).mockResolvedValueOnce({ kind: 'error', status: 500, error: 'boom' } as never)
    await renderPanel()
    expect(screen.getByRole('alert').textContent).toContain('boom')
    await click(button('Retry'))
    expect(screen.getByRole('list', { name: 'Trips' })).toBeTruthy()
  })

  it.each([
    ['Broken Loop', 'Broken Loop'],
    [null, 't3'],
  ])('lists an unreadable trip with Delete only and confirms it (name %s)', async (name, typed) => {
    vi.mocked(client.getUserTrips).mockResolvedValue(
      ok({
        owner,
        trips: [],
        deletedTrips: [],
        currentTripId: null,
        unreadableTrips: [{ id: 't3', name }],
      })
    )
    await renderPanel()
    const item = screen.getByRole('listitem', { name: 'Unreadable trip' })
    expect(within(item).getAllByRole('button').map((b) => b.textContent)).toEqual(['Delete'])
    expect(screen.queryByText('This user has no trips.')).toBeNull()
    await confirmDelete(typed)
    expect(client.deleteUserTrip).toHaveBeenCalledWith('u1', 't3', typed)
  })

  it('explains an UNREADABLE_TRIP failure', async () => {
    vi.mocked(client.deleteUserTrip).mockResolvedValue({
      kind: 'error',
      status: 422,
      code: 'UNREADABLE_TRIP',
      error: 'x',
    } as never)
    await renderPanel()
    await confirmDelete('Moab Loop')
    expect(screen.getByRole('alert').textContent).toContain('cannot be read')
  })

  it('labels an unnamed deleted trip with its id', async () => {
    vi.mocked(client.getUserTrips).mockResolvedValue(
      ok({
        owner,
        trips: [],
        deletedTrips: [{ id: 't4', name: '', deletedAt: '2026-01-03T00:00:00Z' }],
        currentTripId: null,
      })
    )
    await renderPanel()
    expect(within(screen.getByRole('listitem', { name: 't4' })).getByText('t4')).toBeTruthy()
  })
})
