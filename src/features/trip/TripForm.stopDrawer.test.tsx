import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TripStop } from '../../domain/trip/types'
import { deriveStopLabel } from '../../domain/trip/stopFields'

const geocodeAddress = vi.hoisted(() => vi.fn())
const fetchAutocompleteSuggestions = vi.hoisted(() => vi.fn())
vi.mock('../../services/geocoding/geocodingService', () => ({ geocodeAddress }))
vi.mock('../../services/geocoding/autocompleteService', () => ({
  fetchAutocompleteSuggestions,
}))
vi.mock('../../services/campsiteSearch', () => ({
  openExternalLink: vi.fn(),
  extractStateFromAddress: vi.fn(() => null),
}))

import { TripForm } from './TripForm'

const ADDRESS = 'Moab, UT, USA'
const LOCATION = { lat: 38.57, lng: -109.55 }

const renderForm = (stops: TripStop[] = []) => {
  const onAddStop = vi.fn()
  const onRemoveStop = vi.fn()
  const onUpdateStop = vi.fn()
  render(
    <TripForm
      stops={stops}
      onAddStop={onAddStop}
      onRemoveStop={onRemoveStop}
      onUpdateStop={onUpdateStop}
      onReorderStop={vi.fn()}
      selectedStopIds={new Set()}
      onToggleStopSelection={vi.fn()}
      onSelectAllStops={vi.fn()}
      onClearStopSelection={vi.fn()}
    />,
  )
  return { onAddStop, onRemoveStop, onUpdateStop }
}

const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

const openDrawer = async (user: ReturnType<typeof setup>) => {
  await user.click(screen.getByRole('button', { name: 'Add stop' }))
}

const typeAddress = async (user: ReturnType<typeof setup>, text = ADDRESS) => {
  await user.type(screen.getByLabelText(/^Address/), text)
}

const clickSave = (user: ReturnType<typeof setup>) =>
  user.click(screen.getByRole('button', { name: 'Add Stop' }))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  geocodeAddress.mockReset()
  fetchAutocompleteSuggestions.mockReset()
  geocodeAddress.mockImplementation(async (address: string) => ({
    address,
    location: LOCATION,
  }))
  fetchAutocompleteSuggestions.mockResolvedValue({ suggestions: [] })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('TripForm stop drawer: save rules', () => {
  it('saves a stop with only a validated address, deriving the label and leaving dates empty', async () => {
    const user = setup()
    const { onAddStop } = renderForm()
    await openDrawer(user)
    await typeAddress(user)
    await clickSave(user)

    expect(onAddStop).toHaveBeenCalledTimes(1)
    const saved = onAddStop.mock.calls[0][0] as TripStop
    expect(saved.label).toBe(deriveStopLabel(ADDRESS))
    expect(saved.label).toBe('Moab')
    expect(saved.startDate).toBe('')
    expect(saved.endDate).toBe('')
    expect(saved).not.toHaveProperty('reservationNote')
    expect(Object.keys(saved.source ?? {})).not.toContain('fees')
    expect(Object.keys(saved.source ?? {})).not.toContain('amenities')
  })

  it('rejects an empty address with a role=alert error and aria-invalid', async () => {
    const user = setup()
    const { onAddStop } = renderForm()
    await openDrawer(user)
    await clickSave(user)

    expect(onAddStop).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Add an address for this stop.')
    expect(screen.getByLabelText(/^Address/)).toHaveAttribute('aria-invalid', 'true')
  })

  it('rejects arrival after departure with the date-order error', async () => {
    const user = setup()
    const { onAddStop } = renderForm()
    await openDrawer(user)
    await typeAddress(user)
    fireEvent.change(screen.getByLabelText('Arrival'), { target: { value: '2030-06-10' } })
    fireEvent.change(screen.getByLabelText('Departure'), { target: { value: '2030-06-05' } })
    await clickSave(user)

    expect(onAddStop).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Arrival date must be on or before the departure date.',
    )
  })

  it('keeps a user-typed title when an address suggestion is picked afterwards', async () => {
    fetchAutocompleteSuggestions.mockResolvedValue({
      suggestions: [
        {
          id: 's1',
          mainText: 'Arches National Park',
          secondaryText: 'UT, USA',
          location: LOCATION,
        },
      ],
    })
    const user = setup()
    const { onAddStop } = renderForm()
    await openDrawer(user)
    await user.type(screen.getByLabelText('Stop title'), 'My Camp')
    await typeAddress(user, 'Arches')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400)
    })
    await user.click(await screen.findByRole('button', { name: /Arches National Park/ }))

    expect(screen.getByLabelText('Stop title')).toHaveValue('My Camp')
    await clickSave(user)
    expect(onAddStop).toHaveBeenCalledTimes(1)
    expect((onAddStop.mock.calls[0][0] as TripStop).label).toBe('My Camp')
  })
})

describe('TripForm stop card and drawer controls', () => {
  it('renders "Dates not set" on a stop card with no dates', () => {
    renderForm([
      {
        id: 'stop-1',
        label: 'Moab',
        address: ADDRESS,
        startDate: '',
        endDate: '',
        status: 'idle',
      } as TripStop,
    ])
    expect(within(document.querySelector('.stop-item') as HTMLElement).getByText('Dates not set')).toBeInTheDocument()
  })

  it('toggles the manual-entry control text and exposes the starting-point checkbox by label', async () => {
    const user = setup()
    renderForm()
    await openDrawer(user)

    await user.click(screen.getByRole('button', { name: "Can't find it? Enter manually" }))
    expect(
      screen.getByRole('button', { name: 'Use address search instead' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: "Can't find it? Enter manually" }),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Use address search instead' }))
    expect(
      screen.getByRole('button', { name: "Can't find it? Enter manually" }),
    ).toBeInTheDocument()

    const startPoint = screen.getByLabelText('Starting point')
    expect(startPoint).toHaveAttribute('type', 'checkbox')
    await user.click(startPoint)
    expect(startPoint).toBeChecked()
  })
})

const SAVED_STOP = {
  id: 'stop-1',
  label: 'Moab',
  address: ADDRESS,
  startDate: '',
  endDate: '',
  status: 'idle',
  location: LOCATION,
} as TripStop

const openEdit = async (user: ReturnType<typeof setup>) => {
  await user.click(screen.getByRole('button', { name: 'Edit stop' }))
}

const drawer = () => screen.queryByRole('dialog')
const button = (name: string) => screen.getByRole('button', { name })

describe('TripForm stop drawer: delete confirmation', () => {
  it('removes the stop only after Confirm delete', async () => {
    const user = setup()
    const { onRemoveStop } = renderForm([SAVED_STOP])
    await openEdit(user)
    await user.click(button('Delete stop'))

    expect(onRemoveStop).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Delete this stop?')
    const group = screen.getByRole('group', { name: 'Delete this stop?' })
    expect(within(group).getByRole('button', { name: 'Cancel' })).toHaveFocus()

    await user.click(button('Confirm delete'))
    expect(onRemoveStop).toHaveBeenCalledWith('stop-1')
    expect(drawer()).not.toBeInTheDocument()
  })

  it.each(['Cancel', 'Escape'])('keeps the stop and drawer on %s', async (how) => {
    const user = setup()
    const { onRemoveStop } = renderForm([SAVED_STOP])
    await openEdit(user)
    await user.click(button('Delete stop'))
    if (how === 'Escape') {
      await user.keyboard('{Escape}')
    } else {
      const group = screen.getByRole('group', { name: 'Delete this stop?' })
      await user.click(within(group).getByRole('button', { name: 'Cancel' }))
    }

    expect(onRemoveStop).not.toHaveBeenCalled()
    expect(drawer()).toBeInTheDocument()
    expect(screen.queryByText('Delete this stop?')).not.toBeInTheDocument()
    expect(button('Delete stop')).toHaveFocus()
  })
})

describe('TripForm stop drawer: unsaved changes', () => {
  const closers = {
    X: (user: ReturnType<typeof setup>) => user.click(button('Close drawer')),
    Escape: (user: ReturnType<typeof setup>) => user.keyboard('{Escape}'),
    Cancel: (user: ReturnType<typeof setup>) => user.click(button('Cancel')),
    backdrop: (user: ReturnType<typeof setup>) =>
      user.click(document.querySelector('.stop-drawer-backdrop') as HTMLElement),
  }
  const ways = Object.keys(closers) as (keyof typeof closers)[]

  it.each(ways)('closes a clean drawer at once by %s', async (way) => {
    const user = setup()
    renderForm([SAVED_STOP])
    await openEdit(user)
    await closers[way](user)
    expect(drawer()).not.toBeInTheDocument()
  })

  it.each(ways)('asks before closing a dirty drawer by %s', async (way) => {
    const user = setup()
    renderForm()
    await openDrawer(user)
    await user.type(screen.getByLabelText('Stop title'), 'Camp')
    await closers[way](user)

    expect(screen.getByRole('alert')).toHaveTextContent('Discard changes?')
    expect(button('Keep editing')).toHaveFocus()
    await user.click(button('Keep editing'))
    expect(screen.getByLabelText('Stop title')).toHaveValue('Camp')
    expect(screen.getByLabelText('Stop title')).toHaveFocus()

    await closers[way](user)
    await user.click(button('Discard'))
    expect(drawer()).not.toBeInTheDocument()
  })

  it('treats Escape on the discard prompt as Keep editing', async () => {
    const user = setup()
    renderForm()
    await openDrawer(user)
    await user.type(screen.getByLabelText('Stop title'), 'Camp')
    await user.keyboard('{Escape}')
    await user.keyboard('{Escape}')

    expect(screen.queryByText('Discard changes?')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Stop title')).toHaveValue('Camp')
  })

  it('does not ask after a field is restored to its opening value', async () => {
    const user = setup()
    renderForm()
    await openDrawer(user)
    await user.type(screen.getByLabelText('Stop title'), 'a')
    await user.clear(screen.getByLabelText('Stop title'))
    await user.click(button('Close drawer'))
    expect(drawer()).not.toBeInTheDocument()
  })

  it('saves a dirty drawer without asking', async () => {
    const user = setup()
    const { onAddStop } = renderForm()
    await openDrawer(user)
    await typeAddress(user)
    await clickSave(user)
    expect(onAddStop).toHaveBeenCalledTimes(1)
    expect(drawer()).not.toBeInTheDocument()
    expect(screen.queryByText('Discard changes?')).not.toBeInTheDocument()
  })
})

describe('TripForm stop drawer: note limit and focus', () => {
  it('disables Save while the note is over the limit and re-enables it after trimming', async () => {
    const user = setup()
    const { onUpdateStop } = renderForm([{ ...SAVED_STOP, note: 'x'.repeat(2001) }])
    await openEdit(user)
    const save = button('Save Changes')

    expect(save).toBeDisabled()
    expect(save).toHaveAttribute('aria-disabled', 'true')
    expect(save).toHaveAccessibleDescription('Shorten the note by 1 character to save.')
    await user.click(save)
    expect(onUpdateStop).not.toHaveBeenCalled()
    expect(drawer()).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'short' } })
    expect(save).toBeEnabled()
    expect(save).not.toHaveAttribute('aria-describedby')
  })

  it('keeps the reason Save is disabled visible when Notes is collapsed', async () => {
    const user = setup()
    renderForm([{ ...SAVED_STOP, note: 'x'.repeat(2001) }])
    await openEdit(user)
    const reason = 'Shorten the note by 1 character to save.'

    await user.click(screen.getByText('Notes', { selector: 'summary span' }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(screen.getByLabelText('Note')).not.toBeVisible()
    expect(screen.getByText(reason)).toBeVisible()
    expect(button('Save Changes')).toBeDisabled()
    expect(button('Save Changes')).toHaveAccessibleDescription(reason)
  })

  it('wraps Tab inside the drawer and returns focus to the opener on close', async () => {
    const user = setup()
    renderForm()
    const opener = button('Add stop')
    await openDrawer(user)

    within(screen.getByRole('dialog')).getByRole('button', { name: 'Add Stop' }).focus()
    await user.tab()
    expect(button('Close drawer')).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)
    expect(document.activeElement).toHaveTextContent('Add Stop')

    await user.click(button('Close drawer'))
    expect(opener).toHaveFocus()
  })
})

describe('TripForm itinerary: drawer portal, row click and auto focus', () => {
  const props = () => ({
    stops: [SAVED_STOP],
    onAddStop: vi.fn(),
    onRemoveStop: vi.fn(),
    onUpdateStop: vi.fn(),
    onReorderStop: vi.fn(),
    selectedStopIds: new Set<string>(),
    onToggleStopSelection: vi.fn(),
    onSelectAllStops: vi.fn(),
    onClearStopSelection: vi.fn(),
  })

  it('renders the drawer in place when no overlayContainer is given', async () => {
    const user = setup()
    const { container } = render(<TripForm {...props()} />)
    await openDrawer(user)
    expect(container.contains(screen.getByRole('dialog'))).toBe(true)
  })

  it('portals the drawer into overlayContainer when one is given', async () => {
    const user = setup()
    const overlay = document.body.appendChild(document.createElement('div'))
    const { container, unmount } = render(
      <TripForm {...props()} overlayContainer={overlay} />,
    )
    await openDrawer(user)
    const dialog = screen.getByRole('dialog')
    expect(container.contains(dialog)).toBe(false)
    expect(dialog.parentElement).toBe(overlay)
    unmount()
    overlay.remove()
  })

  it('opens the stop on a row click, reports it and returns focus to Edit', async () => {
    const user = setup()
    const onCurrentStopChange = vi.fn()
    const onSelectStop = vi.fn()
    render(
      <TripForm
        {...props()}
        onCurrentStopChange={onCurrentStopChange}
        onSelectStop={onSelectStop}
      />,
    )
    await user.click(screen.getByRole('heading', { name: 'Moab' }))
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Edit: Moab')
    expect(onCurrentStopChange).toHaveBeenCalledWith('stop-1')
    expect(onSelectStop).toHaveBeenCalledWith('stop-1')

    await user.click(button('Close drawer'))
    expect(button('Edit stop')).toHaveFocus()
  })

  it('scrolls the auto-focus stop into view when the key changes', async () => {
    const original = Element.prototype.scrollIntoView
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    try {
      const { rerender } = render(
        <TripForm {...props()} autoFocusStopId="stop-1" autoFocusKey="k1" />,
      )
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50)
      })
      expect(scrollIntoView).toHaveBeenCalledTimes(1)
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' })
      expect(scrollIntoView.mock.contexts[0]).toBe(
        document.querySelector('.stop-item[data-stop-id="stop-1"]'),
      )

      rerender(<TripForm {...props()} autoFocusStopId="stop-1" autoFocusKey="k2" />)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50)
      })
      expect(scrollIntoView).toHaveBeenCalledTimes(2)
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })
})
