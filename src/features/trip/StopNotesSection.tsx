import { STOP_NOTE_MAX_LENGTH } from '../../domain/trip/stopFields'
import { FormSection } from './FormSection'
import { hasText, NOTE_WARN_THRESHOLD } from './stopFormSummary'
import type { StopFormValues } from './StopFormFields'

type StopNotesSectionProps = {
  uid: string
  open: boolean
  onOpenChange: (open: boolean) => void
  values: Partial<StopFormValues>
  onFieldChange: (field: keyof StopFormValues, value: string) => void
}

export const StopNotesSection = ({
  uid,
  open,
  onOpenChange,
  values,
  onFieldChange,
}: StopNotesSectionProps) => {
  const noteLength = (values.note || '').length
  const noteRemaining = STOP_NOTE_MAX_LENGTH - noteLength
  const overLimit = noteRemaining < 0
  const noteSummary = hasText(values.note) ? '1 note' : ''

  return (
    <FormSection
      id={`${uid}-notes`}
      title="Notes"
      summary={noteSummary}
      open={open}
      onOpenChange={onOpenChange}
    >
      <div className="field">
        <div className="label-row">
          <label htmlFor={`${uid}-note`}>Note</label>
          <span className="note-count">
            {noteLength}/{STOP_NOTE_MAX_LENGTH}
          </span>
        </div>
        <p className="visually-hidden" role="status">
          {!overLimit && noteRemaining <= NOTE_WARN_THRESHOLD
            ? noteRemaining === 0
              ? 'Character limit reached.'
              : `${noteRemaining} ${noteRemaining === 1 ? 'character' : 'characters'} left.`
            : ''}
        </p>
        <textarea
          id={`${uid}-note`}
          name="note"
          autoComplete="off"
          value={values.note || ''}
          onChange={(event) => onFieldChange('note', event.target.value)}
          aria-invalid={overLimit ? true : undefined}
          aria-describedby={overLimit ? 'stop-notes-limit' : undefined}
          maxLength={STOP_NOTE_MAX_LENGTH}
          rows={4}
          placeholder="Parking details, check-in info, reminders…"
        />
        {overLimit && (
          <p id="stop-notes-limit" className="field-error" role="status">
            {-noteRemaining} {noteRemaining === -1 ? 'character' : 'characters'} over the limit
          </p>
        )}
      </div>
    </FormSection>
  )
}
