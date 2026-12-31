import { useEffect, useRef, useState } from 'react'
import {
  StopFormFields,
  type StopFormValues,
  type StopFormValidationState,
  type StopFormErrorField,
} from './StopFormFields'
import type { SuggestionItem } from './StopFormFields'
import type { TripStop } from '../../domain/trip/types'
import type { MapBounds } from '../../services/campsiteSearch'
import { STOP_NOTE_MAX_LENGTH } from '../../domain/trip/stopFields'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import './StopDrawer.css'

type StopFormFieldValue = string | boolean | { lat: number; lng: number } | null

type StopDrawerProps = {
  isOpen: boolean
  stop: TripStop | null
  mode: 'add' | 'edit'
  predictions: SuggestionItem[]
  validationState: StopFormValidationState
  error: string
  errorField?: StopFormErrorField | null
  errorKey?: number
  formValues: Partial<StopFormValues>
  mapBounds?: MapBounds
  isValidatingAddress?: boolean
  isDirty: boolean
  isNoteOverLimit: boolean
  onFieldChange: (field: keyof StopFormValues, value: StopFormFieldValue) => void
  onSelectPrediction: (item: SuggestionItem) => void
  onGenerateSourceUrl: () => void
  onValidateCurrentAddress?: () => void
  onSave: () => void
  onCancel: () => void
  onDelete?: () => void
}

type PromptTarget = 'delete' | 'deleteCancel' | 'keepEditing' | 'form'

/** Mounted only while open, so prompt state starts fresh every time. */
const StopDrawerPanel = ({
  stop,
  mode,
  predictions,
  validationState,
  error,
  errorField,
  errorKey,
  formValues,
  mapBounds,
  isValidatingAddress,
  isDirty,
  isNoteOverLimit,
  onFieldChange,
  onSelectPrediction,
  onGenerateSourceUrl,
  onValidateCurrentAddress,
  onSave,
  onCancel,
  onDelete,
}: Omit<StopDrawerProps, 'isOpen'>) => {
  const [prompt, setPrompt] = useState<'delete' | 'discard' | null>(null)
  const drawerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const deleteRef = useRef<HTMLButtonElement>(null)
  const deleteCancelRef = useRef<HTMLButtonElement>(null)
  const keepEditingRef = useRef<HTMLButtonElement>(null)
  const lastFieldRef = useRef<HTMLElement | null>(null)
  const pendingFocus = useRef<PromptTarget | null>(null)

  useFocusTrap(drawerRef, true)

  // Move focus once the prompt change has rendered.
  useEffect(() => {
    const target = pendingFocus.current
    pendingFocus.current = null
    if (target === 'delete') deleteRef.current?.focus()
    if (target === 'deleteCancel') deleteCancelRef.current?.focus()
    if (target === 'keepEditing') keepEditingRef.current?.focus()
    if (target === 'form') {
      const field = lastFieldRef.current?.isConnected
        ? lastFieldRef.current
        : contentRef.current?.querySelector('input')
      field?.focus()
    }
  }, [prompt])

  const showPrompt = (next: 'delete' | 'discard' | null, focus: PromptTarget) => {
    pendingFocus.current = focus
    setPrompt(next)
  }

  const requestClose = () => {
    if (!isDirty) {
      onCancel()
    } else if (prompt === 'discard') {
      keepEditingRef.current?.focus()
    } else {
      showPrompt('discard', 'keepEditing')
    }
  }

  const handleEscape = () => {
    if (prompt === 'delete') showPrompt(null, 'delete')
    else if (prompt === 'discard') showPrompt(null, 'form')
    else requestClose()
  }

  // Handle ESC key; re-subscribes each render so it sees the current prompt state
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleEscape()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  })

  // Prevent body scroll while the drawer is open
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = 'unset'
    }
  }, [])

  // Focus management
  useEffect(() => {
    // Focus will be managed by drawer on mount
    const timer = setTimeout(() => {
      const firstInput = document.querySelector(
        '.stop-drawer-content input'
      ) as HTMLInputElement
      if (firstInput) {
        firstInput.focus()
      }
    }, 100)
    return () => clearTimeout(timer)
  }, [])

  const noteExcess = (formValues.note || '').length - STOP_NOTE_MAX_LENGTH

  const drawerTitle =
    mode === 'add'
      ? 'Add New Stop'
      : `Edit: ${stop?.label || 'Stop'}`

  return (
    <>
      {/* Backdrop */}
      <div
        className="stop-drawer-backdrop"
        onClick={requestClose}
        role="presentation"
      />

      {/* Drawer */}
      <div
        ref={drawerRef}
        className="stop-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
      >
        <div className="stop-drawer-header">
          <h2 id="drawer-title">{drawerTitle}</h2>
          <button
            className="stop-drawer-close"
            onClick={requestClose}
            aria-label="Close drawer"
            type="button"
          >
            ✕
          </button>
        </div>

        <div
          ref={contentRef}
          className="stop-drawer-content"
          onFocus={(event) => {
            lastFieldRef.current = event.target
          }}
        >
          <StopFormFields
            isEditing={mode === 'edit'}
            values={formValues}
            predictions={predictions}
            mapBounds={mapBounds}
            validationState={validationState}
            error={error}
            errorField={errorField}
            errorKey={errorKey}
            onFieldChange={onFieldChange}
            onSelectPrediction={onSelectPrediction}
            onGenerateSourceUrl={onGenerateSourceUrl}
            onValidateCurrentAddress={onValidateCurrentAddress}
            isValidatingAddress={isValidatingAddress}
            distanceFromPreviousMeters={stop?.distanceFromPreviousMeters}
            estimatedFuelCost={stop?.estimatedFuelCost}
          />

          {!validationState.message && validationState.predictionStatus === 'blocked' && (
            <p className="form-error">
              Autocomplete is unavailable right now. Check network access and
              geocoding provider availability.
            </p>
          )}
          {!validationState.message && validationState.predictionStatus === 'empty' && (
            <p className="muted">No address suggestions yet.</p>
          )}
        </div>

        {prompt === 'discard' && (
          <div className="drawer-prompt drawer-discard" role="group" aria-labelledby="discard-prompt">
            <p id="discard-prompt" role="alert">
              Discard changes?
            </p>
            <button className="danger" type="button" onClick={onCancel}>
              Discard
            </button>
            <button
              ref={keepEditingRef}
              className="ghost"
              type="button"
              onClick={() => showPrompt(null, 'form')}
            >
              Keep editing
            </button>
          </div>
        )}

        <div className="stop-drawer-footer">
          {isNoteOverLimit && prompt !== 'delete' && (
            <p id="stop-save-reason" className="field-error footer-save-reason">
              Shorten the note by {noteExcess} {noteExcess === 1 ? 'character' : 'characters'} to save.
            </p>
          )}
          <div className="footer-actions-left">
            {mode === 'edit' && onDelete && prompt !== 'delete' && (
              <button
                ref={deleteRef}
                className="danger"
                type="button"
                onClick={() => showPrompt('delete', 'deleteCancel')}
                aria-label="Delete stop"
              >
                Delete
              </button>
            )}
            {mode === 'edit' && onDelete && prompt === 'delete' && (
              <div className="drawer-prompt" role="group" aria-labelledby="delete-prompt">
                <p id="delete-prompt" role="alert">
                  Delete this stop?
                </p>
                <button className="danger" type="button" onClick={onDelete}>
                  Confirm delete
                </button>
                <button
                  ref={deleteCancelRef}
                  className="ghost"
                  type="button"
                  onClick={() => showPrompt(null, 'delete')}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
          {prompt !== 'delete' && (
            <div className="footer-actions-right">
              <button
                className="ghost"
                type="button"
                onClick={requestClose}
              >
                Cancel
              </button>
              <button
                className="primary"
                type="button"
                onClick={onSave}
                disabled={isNoteOverLimit}
                aria-disabled={isNoteOverLimit}
                aria-describedby={isNoteOverLimit ? 'stop-save-reason' : undefined}
              >
                {mode === 'add' ? 'Add Stop' : 'Save Changes'}
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  )
}

export const StopDrawer = ({ isOpen, ...props }: StopDrawerProps) =>
  isOpen ? <StopDrawerPanel {...props} /> : null
