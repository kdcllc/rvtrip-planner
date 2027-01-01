import { requiresCheckInOut } from '../../utils/siteType'
import type { TripStopSourceName } from '../../domain/trip/types'
import type { MapBounds } from '../../services/campsiteSearch'
import { CampsiteSearch } from './CampsiteSearch'
import { FormSection } from './FormSection'
import { ALL_SITE_TYPES, SITE_TYPES_BY_SOURCE } from './siteTypes'
import { staySummary } from './stopFormSummary'
import type { StopFormValues } from './StopFormFields'

type StopStaySectionProps = {
  uid: string
  ids: { checkOut: string; checkOutError: string }
  open: boolean
  onOpenChange: (open: boolean) => void
  isEditing: boolean
  values: Partial<StopFormValues>
  mapBounds?: MapBounds
  checkOutError: string
  onFieldChange: (field: keyof StopFormValues, value: string) => void
  onGenerateSourceUrl: () => void
}

export const StopStaySection = ({
  uid,
  ids,
  open,
  onOpenChange,
  isEditing,
  values,
  mapBounds,
  checkOutError,
  onFieldChange,
  onGenerateSourceUrl,
}: StopStaySectionProps) => {
  const isReserved = values.reservationStatus === 'reserved'
  const siteTypeOptions =
    values.sourceName && SITE_TYPES_BY_SOURCE[values.sourceName as TripStopSourceName]
      ? SITE_TYPES_BY_SOURCE[values.sourceName as TripStopSourceName]
      : !values.sourceName
        ? ALL_SITE_TYPES
        : []
  const legacySiteType =
    values.sourceSiteType &&
    !siteTypeOptions.some((type) => type.value === values.sourceSiteType)
      ? values.sourceSiteType
      : ''

  return (
    <FormSection
      id={`${uid}-stay`}
      title="Stay"
      summary={staySummary(values)}
      open={open}
      onOpenChange={onOpenChange}
    >
      {!isEditing && mapBounds && (
        <CampsiteSearch
          address={values.address || ''}
          mapBounds={mapBounds}
          location={values.location}
        />
      )}
      <div className="field">
        <label htmlFor={`${uid}-source-name`}>Source name</label>
        <select
          id={`${uid}-source-name`}
          name="sourceName"
          value={values.sourceName || ''}
          onChange={(event) => {
            const newSourceName = event.target.value as TripStopSourceName
            onFieldChange('sourceName', newSourceName)
            onFieldChange('sourceSiteType', '')
            onFieldChange('checkInTime', '')
            onFieldChange('checkOutTime', '')
          }}
        >
          <option value="">None</option>
          <option value="RV Life">RV Life</option>
          <option value="Hipcamp">Hipcamp</option>
          <option value="Campendium">Campendium</option>
          <option value="Harvest Hosts">Harvest Hosts</option>
          <option value="RV Parky">RV Parky</option>
          <option value="Recreation.gov">Recreation.gov</option>
          <option value="SC State Parks">SC State Parks</option>
          <option value="NC State Parks">NC State Parks</option>
          <option value="Other">Other</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${uid}-source-url`}>Listing URL</label>
        <div className="listing-url-row">
          <input
            id={`${uid}-source-url`}
            name="sourceUrl"
            spellCheck={false}
            type="url"
            inputMode="url"
            autoComplete="url"
            value={values.sourceUrl || ''}
            onChange={(event) => onFieldChange('sourceUrl', event.target.value)}
            placeholder="https://…"
          />
          <button
            className="ghost small"
            type="button"
            onClick={onGenerateSourceUrl}
          >
            Generate TruckMap URL
          </button>
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${uid}-site-type`}>Site type</label>
        <select
          id={`${uid}-site-type`}
          name="sourceSiteType"
          value={values.sourceSiteType || ''}
          onChange={(event) => {
            const nextSiteType = event.target.value
            onFieldChange('sourceSiteType', nextSiteType)

            if (requiresCheckInOut(nextSiteType)) {
              onFieldChange('checkInTime', values.checkInTime || '14:00')
              onFieldChange('checkOutTime', values.checkOutTime || '11:00')
            } else {
              onFieldChange('checkInTime', '')
              onFieldChange('checkOutTime', '')
            }
          }}
        >
          <option value="">
            {values.sourceName
              ? 'Select a site type…'
              : 'Select source first or choose type…'}
          </option>
          {siteTypeOptions.map((type) => (
            <option key={type.value} value={type.value}>
              {type.label}
            </option>
          ))}
          {legacySiteType && (
            <option value={legacySiteType}>{legacySiteType} (legacy)</option>
          )}
        </select>
      </div>
      {requiresCheckInOut(values.sourceSiteType) && (
        <div className="field-group">
          <div className="field-row">
            <div className="field">
              <label htmlFor={`${uid}-check-in`}>Check-in time</label>
              <input
                id={`${uid}-check-in`}
                name="checkInTime"
                type="time"
                value={values.checkInTime || ''}
                onChange={(event) => onFieldChange('checkInTime', event.target.value)}
                disabled={values.isStartPoint}
              />
            </div>
            <div className="field">
              <label htmlFor={ids.checkOut}>Check-out time</label>
              <input
                id={ids.checkOut}
                name="checkOutTime"
                type="time"
                value={values.checkOutTime || ''}
                onChange={(event) => onFieldChange('checkOutTime', event.target.value)}
                aria-invalid={checkOutError ? 'true' : undefined}
                aria-describedby={checkOutError ? ids.checkOutError : undefined}
              />
            </div>
          </div>
          {checkOutError && (
            <p id={ids.checkOutError} className="field-error" role="alert">
              {checkOutError}
            </p>
          )}
        </div>
      )}
      <div className="field">
        <label htmlFor={`${uid}-nightly`}>Nightly cost</label>
        <input
          id={`${uid}-nightly`}
          name="nightlyCost"
          spellCheck={false}
          autoComplete="off"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          value={values.nightlyCost || ''}
          onChange={(event) => onFieldChange('nightlyCost', event.target.value)}
          placeholder="35.00…"
        />
      </div>
      <div className="field">
        <label htmlFor={`${uid}-reservation-status`}>Reservation status</label>
        <select
          id={`${uid}-reservation-status`}
          name="reservationStatus"
          value={values.reservationStatus || 'unreserved'}
          onChange={(event) => onFieldChange('reservationStatus', event.target.value)}
        >
          <option value="unreserved">Unreserved</option>
          <option value="reserved">Reserved</option>
        </select>
      </div>
      {isReserved && (
        <>
          <div className="field">
            <label htmlFor={`${uid}-confirmation`}>Confirmation number</label>
            <input
              id={`${uid}-confirmation`}
              name="confirmationNumber"
              spellCheck={false}
              type="text"
              autoComplete="off"
              value={values.confirmationNumber || ''}
              onChange={(event) => onFieldChange('confirmationNumber', event.target.value)}
              placeholder="RES-12345…"
            />
          </div>
          <div className="field">
            <label htmlFor={`${uid}-site-number`}>Site number</label>
            <input
              id={`${uid}-site-number`}
              name="siteNumber"
              spellCheck={false}
              type="text"
              autoComplete="off"
              value={values.siteNumber || ''}
              onChange={(event) => onFieldChange('siteNumber', event.target.value)}
              placeholder="A-42…"
            />
          </div>
          <div className="field">
            <label htmlFor={`${uid}-phone`}>Contact phone</label>
            <input
              id={`${uid}-phone`}
              name="contactPhone"
              spellCheck={false}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={values.contactPhone || ''}
              onChange={(event) => onFieldChange('contactPhone', event.target.value)}
              placeholder="(555) 123-4567…"
            />
          </div>
        </>
      )}
    </FormSection>
  )
}
