import type { StopFormValidationState, StopFormValues, SuggestionItem } from './StopFormFields'

type StopAddressFieldProps = {
  ids: { address: string; addressError: string; manualHint: string }
  inputRef: React.Ref<HTMLInputElement>
  values: Partial<StopFormValues>
  predictions: SuggestionItem[]
  validationState?: StopFormValidationState
  addressError: string
  isValidatingAddress?: boolean
  onFieldChange: (field: keyof StopFormValues, value: string | boolean) => void
  onSelectPrediction: (item: SuggestionItem) => void
  onValidateCurrentAddress?: () => void
}

export const StopAddressField = ({
  ids,
  inputRef,
  values,
  predictions,
  validationState,
  addressError,
  isValidatingAddress,
  onFieldChange,
  onSelectPrediction,
  onValidateCurrentAddress,
}: StopAddressFieldProps) => (
  <div className="field">
    <label htmlFor={ids.address}>
      Address <span className="required-mark" aria-hidden="true">*</span>
    </label>
    <div className="address-field">
      <input
        id={ids.address}
        name="address"
        spellCheck={false}
        autoComplete="off"
        ref={inputRef}
        value={values.address || ''}
        onChange={(event) => onFieldChange('address', event.target.value)}
        placeholder="Grand Canyon Village, AZ…"
        aria-required="true"
        aria-invalid={addressError ? 'true' : undefined}
        aria-describedby={addressError ? ids.addressError : undefined}
      />
      {addressError && (
        <p id={ids.addressError} className="field-error" role="alert">
          {addressError}
        </p>
      )}
      {isValidatingAddress && (
        <p className="address-validation-message validating" role="status">
          Validating address…
        </p>
      )}
      {!isValidatingAddress && validationState?.message && validationState.lastValidatedAddress === values.address && (
        <p
          className={`address-validation-message ${validationState.status === 'invalid' ? 'invalid' : 'valid'}`}
          role="status"
        >
          {validationState.message}
        </p>
      )}
      {predictions.length > 0 && !values.manualAddress ? (
        <div className="address-suggestions" role="listbox">
          {predictions.map((prediction) => (
            <button
              key={prediction.id}
              className="address-suggestion"
              type="button"
              onMouseDown={(event) => {
                event.preventDefault()
              }}
              onClick={() => onSelectPrediction(prediction)}
            >
              <span className="suggestion-primary">{prediction.mainText}</span>
              {prediction.secondaryText ? (
                <span className="suggestion-secondary">
                  {prediction.secondaryText}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
    <div className="address-actions">
      <button
        className="text-button"
        type="button"
        aria-describedby={values.manualAddress ? ids.manualHint : undefined}
        onClick={() => onFieldChange('manualAddress', !values.manualAddress)}
      >
        {values.manualAddress ? 'Use address search instead' : "Can't find it? Enter manually"}
      </button>
      {!values.manualAddress && values.address && predictions.length === 0 && onValidateCurrentAddress && (
        <button
          className="text-button"
          type="button"
          onClick={onValidateCurrentAddress}
          disabled={isValidatingAddress}
          title="Validate this address without selecting from suggestions"
        >
          {isValidatingAddress ? 'Validating…' : 'Validate'}
        </button>
      )}
    </div>
    {values.manualAddress && (
      <p id={ids.manualHint} className="manual-address-hint muted" role="status">
        Manual entry: address validation is skipped.
      </p>
    )}
  </div>
)
