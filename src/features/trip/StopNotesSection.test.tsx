// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { STOP_NOTE_MAX_LENGTH } from '../../domain/trip/stopFields'
import { StopNotesSection } from './StopNotesSection'

const renderNotes = (note: string) => {
  render(
    <StopNotesSection
      uid="u"
      open
      onOpenChange={vi.fn()}
      values={{ note }}
      onFieldChange={vi.fn()}
    />,
  )
  return screen.getByLabelText<HTMLTextAreaElement>('Note')
}

afterEach(cleanup)

describe('StopNotesSection over-limit note', () => {
  it('shows the full text, the excess and an invalid state', () => {
    const note = 'x'.repeat(STOP_NOTE_MAX_LENGTH + 100)
    const textarea = renderNotes(note)
    expect(textarea.value).toBe(note)
    expect(textarea).toHaveAttribute('aria-invalid', 'true')
    const message = screen.getByText('100 characters over the limit')
    expect(message).toHaveAttribute('id', 'stop-notes-limit')
    expect(message).toHaveAttribute('role', 'status')
    expect(screen.queryByText(/characters left|limit reached/)).not.toBeInTheDocument()
  })

  it('uses the singular for one character over', () => {
    renderNotes('x'.repeat(STOP_NOTE_MAX_LENGTH + 1))
    expect(screen.getByText('1 character over the limit')).toBeInTheDocument()
  })

  it('uses the singular for one character left', () => {
    renderNotes('x'.repeat(STOP_NOTE_MAX_LENGTH - 1))
    expect(screen.getByText('1 character left.')).toBeInTheDocument()
  })

  it('is valid at exactly the limit', () => {
    const textarea = renderNotes('x'.repeat(STOP_NOTE_MAX_LENGTH))
    expect(textarea).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByText(/over the limit/)).not.toBeInTheDocument()
  })
})
