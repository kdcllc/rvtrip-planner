import { formatDistance } from '../../domain/trip/distance'
import { FormSection } from './FormSection'
import type { StopFormValues } from './StopFormFields'

type StopCostsSectionProps = {
  uid: string
  open: boolean
  onOpenChange: (open: boolean) => void
  values: Partial<StopFormValues>
  distanceFromPreviousMeters?: number
  estimatedFuelCost?: number
  onFieldChange: (field: keyof StopFormValues, value: string) => void
}

export const StopCostsSection = ({
  uid,
  open,
  onOpenChange,
  values,
  distanceFromPreviousMeters,
  estimatedFuelCost,
  onFieldChange,
}: StopCostsSectionProps) => {
  const actualGasCost = Number.parseFloat(values.actualGasCost || '0') || 0
  const actualFoodCost = Number.parseFloat(values.actualFoodCost || '0') || 0
  const actualMiscCost = Number.parseFloat(values.actualMiscCost || '0') || 0
  const actualStopTotal = actualGasCost + actualFoodCost + actualMiscCost

  return (
    <FormSection
      id={`${uid}-costs`}
      title="Travel & costs"
      open={open}
      onOpenChange={onOpenChange}
    >
      <dl className="readonly-list">
        <div className="readonly-item">
          <dt>Distance to this stop</dt>
          <dd>
            {distanceFromPreviousMeters
              ? formatDistance(distanceFromPreviousMeters)
              : 'Data not available'}
          </dd>
        </div>
        <div className="readonly-item">
          <dt>Estimated fuel cost</dt>
          <dd>
            {estimatedFuelCost !== undefined && estimatedFuelCost > 0
              ? `$${estimatedFuelCost.toFixed(2)}`
              : 'Data not available'}
          </dd>
        </div>
      </dl>
      <div className="field">
        <label htmlFor={`${uid}-gas`}>Actual gas cost</label>
        <input
          id={`${uid}-gas`}
          name="actualGasCost"
          spellCheck={false}
          autoComplete="off"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          value={values.actualGasCost || ''}
          onChange={(event) => onFieldChange('actualGasCost', event.target.value)}
          placeholder="62.50…"
        />
      </div>
      <div className="field">
        <label htmlFor={`${uid}-food`}>Actual food cost</label>
        <input
          id={`${uid}-food`}
          name="actualFoodCost"
          spellCheck={false}
          autoComplete="off"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          value={values.actualFoodCost || ''}
          onChange={(event) => onFieldChange('actualFoodCost', event.target.value)}
          placeholder="48.25…"
        />
      </div>
      <div className="field">
        <label htmlFor={`${uid}-misc`}>Actual misc cost</label>
        <input
          id={`${uid}-misc`}
          name="actualMiscCost"
          spellCheck={false}
          autoComplete="off"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          value={values.actualMiscCost || ''}
          onChange={(event) => onFieldChange('actualMiscCost', event.target.value)}
          placeholder="15.00…"
        />
      </div>
      <dl className="readonly-list">
        <div className="readonly-item">
          <dt>Actual stop total</dt>
          <dd>${actualStopTotal.toFixed(2)}</dd>
        </div>
      </dl>
    </FormSection>
  )
}
