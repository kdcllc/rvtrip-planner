import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { STOP_NOTE_MAX_LENGTH } from '../../domain/trip/stopFields'
import type { TripStopSourceName } from '../../domain/trip/types'
import type { MapBounds } from '../../services/campsiteSearch'
import { StopAddressField } from './StopAddressField'
import { StopCostsSection } from './StopCostsSection'
import { StopNotesSection } from './StopNotesSection'
import { StopStaySection } from './StopStaySection'
import { hasActualCosts, hasStayData, hasText } from './stopFormSummary'

export type SuggestionItem = {
  id: string
  mainText: string
  secondaryText: string
  location?: { lat: number; lng: number }
}

export type StopFormValues = {
  label: string
  address: string
  startDate: string
  endDate: string
  checkInTime: string
  checkOutTime: string
  note: string
  isStartPoint?: boolean
  manualAddress?: boolean
  sourceName: TripStopSourceName | ''
  sourceUrl: string
  sourceSiteType: string
  location: { lat: number; lng: number } | null
  // Reservation fields
  reservationStatus: string
  confirmationNumber: string
  siteNumber: string
  contactPhone: string
  nightlyCost: string
  actualGasCost: string
  actualFoodCost: string
  actualMiscCost: string
}

export type StopFormValidationState = {
  status: 'idle' | 'validating' | 'valid' | 'invalid'
  message: string
  lastValidatedAddress: string
  predictionStatus: 'idle' | 'loading' | 'empty' | 'blocked'
}

/** The field a save error belongs to; drives inline message, aria wiring and focus. */
export type StopFormErrorField = 'address' | 'dates' | 'checkOutTime'

type StopFormFieldValue = string | boolean | { lat: number; lng: number }

type StopFormFieldsProps = {
  isEditing?: boolean
  values: Partial<StopFormValues>
  predictions: SuggestionItem[]
  mapBounds?: MapBounds
  validationState?: StopFormValidationState
  error?: string
  errorField?: StopFormErrorField | null
  /** Changes on every failed save so focus moves even when the same error repeats. */
  errorKey?: number
  onFieldChange: (field: keyof StopFormValues, value: StopFormFieldValue) => void
  onSelectPrediction: (item: SuggestionItem) => void
  onGenerateSourceUrl: () => void
  onValidateCurrentAddress?: () => void
  isValidatingAddress?: boolean
  addressInputRef?: React.RefObject<HTMLInputElement>
  distanceFromPreviousMeters?: number
  estimatedFuelCost?: number
  children?: ReactNode
}

export const StopFormFields = ({
  isEditing = false,
  values,
  predictions,
  mapBounds,
  validationState,
  error,
  errorField = null,
  errorKey = 0,
  onFieldChange,
  onSelectPrediction,
  onGenerateSourceUrl,
  onValidateCurrentAddress,
  isValidatingAddress,
  addressInputRef,
  distanceFromPreviousMeters,
  estimatedFuelCost,
  children,
}: StopFormFieldsProps) => {
  const internalAddressRef = useRef<HTMLInputElement | null>(null)
  const ref = addressInputRef || internalAddressRef
  const uid = useId()
  const ids = {
    address: `${uid}-address`,
    addressError: `${uid}-address-error`,
    manualHint: `${uid}-manual-hint`,
    title: `${uid}-title`,
    titleHint: `${uid}-title-hint`,
    startPoint: `${uid}-start-point`,
    startDate: `${uid}-start-date`,
    endDate: `${uid}-end-date`,
    dateError: `${uid}-date-error`,
    checkOut: `${uid}-check-out`,
    checkOutError: `${uid}-check-out-error`,
  }

  // Sections open by default only when editing a stop that already holds data.
  // Initial state only: typing never re-collapses or re-opens a section.
  const [stayOpen, setStayOpen] = useState(() => isEditing && hasStayData(values))
  const [notesOpen, setNotesOpen] = useState(() => isEditing && hasText(values.note))
  const [costsOpen, setCostsOpen] = useState(() => isEditing && hasActualCosts(values))

  const noteExcess = (values.note || '').length - STOP_NOTE_MAX_LENGTH

  // Move focus to the field a failed save concerns, opening its section first.
  useEffect(() => {
    if (!errorKey || !errorField) {
      return
    }
    if (errorField === 'checkOutTime') {
      setStayOpen(true)
    }
    const targetId =
      errorField === 'address'
        ? ids.address
        : errorField === 'dates'
          ? ids.startDate
          : ids.checkOut
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(targetId)?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorKey])

  const addressError = errorField === 'address' && error ? error : ''
  const dateError = errorField === 'dates' && error ? error : ''
  const checkOutError = errorField === 'checkOutTime' && error ? error : ''

  return (
    <div className="form-grid">
      <StopAddressField
        ids={ids}
        inputRef={ref}
        values={values}
        predictions={predictions}
        validationState={validationState}
        addressError={addressError}
        isValidatingAddress={isValidatingAddress}
        onFieldChange={onFieldChange}
        onSelectPrediction={onSelectPrediction}
        onValidateCurrentAddress={onValidateCurrentAddress}
      />

      <div className="field">
        <label htmlFor={ids.title}>Stop title</label>
        <input
          id={ids.title}
          name="label"
          autoComplete="off"
          value={values.label || ''}
          onChange={(event) => onFieldChange('label', event.target.value)}
          placeholder="Grand Canyon Village…"
          disabled={values.isStartPoint}
          aria-describedby={values.isStartPoint ? undefined : ids.titleHint}
        />
        {!values.isStartPoint && (
          <p id={ids.titleHint} className="muted">
            Optional. Filled in from the address if left blank.
          </p>
        )}
        <label className="checkbox-row" htmlFor={ids.startPoint}>
          <input
            id={ids.startPoint}
            name="isStartPoint"
            type="checkbox"
            checked={values.isStartPoint || false}
            onChange={(event) => {
              const checked = event.target.checked
              onFieldChange('isStartPoint', checked)
              if (checked && values.endDate) {
                onFieldChange('startDate', values.endDate)
              }
            }}
          />
          <span>Starting point</span>
        </label>
      </div>

      <div className="field-group">
        <div className="field-row">
          <div className="field">
            <label htmlFor={ids.startDate}>Arrival</label>
            <input
              id={ids.startDate}
              name="startDate"
              type="date"
              value={values.startDate || ''}
              onChange={(event) => onFieldChange('startDate', event.target.value)}
              disabled={values.isStartPoint}
              aria-invalid={dateError ? 'true' : undefined}
              aria-describedby={dateError ? ids.dateError : undefined}
            />
          </div>
          <div className="field">
            <label htmlFor={ids.endDate}>
              {values.isStartPoint ? 'Departure (used for weather)' : 'Departure'}
            </label>
            <input
              id={ids.endDate}
              name="endDate"
              type="date"
              value={values.endDate || ''}
              onChange={(event) => {
                const nextDate = event.target.value
                onFieldChange('endDate', nextDate)
                if (values.isStartPoint) {
                  onFieldChange('startDate', nextDate)
                }
              }}
              aria-invalid={dateError ? 'true' : undefined}
              aria-describedby={dateError ? ids.dateError : undefined}
            />
          </div>
        </div>
        {dateError && (
          <p id={ids.dateError} className="field-error" role="alert">
            {dateError}
          </p>
        )}
      </div>

      <StopStaySection
        uid={uid}
        ids={ids}
        open={stayOpen}
        onOpenChange={setStayOpen}
        isEditing={isEditing}
        values={values}
        mapBounds={mapBounds}
        checkOutError={checkOutError}
        onFieldChange={onFieldChange}
        onGenerateSourceUrl={onGenerateSourceUrl}
      />

      <StopNotesSection
        uid={uid}
        open={notesOpen}
        onOpenChange={setNotesOpen}
        values={values}
        onFieldChange={onFieldChange}
      />
      {/* The message inside Notes is hidden while collapsed, so repeat why Save is disabled. */}
      {!notesOpen && noteExcess > 0 && (
        <p className="field-error">
          Note is over the limit by {noteExcess} characters. Open Notes to shorten it.
        </p>
      )}

      {isEditing && (
        <StopCostsSection
          uid={uid}
          open={costsOpen}
          onOpenChange={setCostsOpen}
          values={values}
          distanceFromPreviousMeters={distanceFromPreviousMeters}
          estimatedFuelCost={estimatedFuelCost}
          onFieldChange={onFieldChange}
        />
      )}

      {children}
    </div>
  )
}
