import { requiresCheckInOut } from '../../utils/siteType'
import { STOP_NOTE_MAX_LENGTH, deriveStopLabel } from '../../domain/trip/stopFields'
import type { TripStop, TripStopSourceName } from '../../domain/trip/types'
import type { StopFormErrorField, StopFormValues } from './StopFormFields'

export const STARTING_POINT_LABEL = 'Starting point'

export const EMPTY_STOP_FORM_VALUES: Partial<StopFormValues> = {
  label: '',
  address: '',
  startDate: '',
  endDate: '',
  checkInTime: '',
  checkOutTime: '',
  note: '',
  manualAddress: false,
  sourceName: '',
  sourceUrl: '',
  sourceSiteType: '',
  location: null,
  reservationStatus: '',
  confirmationNumber: '',
  siteNumber: '',
  contactPhone: '',
  nightlyCost: '',
  actualGasCost: '',
  actualFoodCost: '',
  actualMiscCost: '',
}

export function stopToFormValues(stop: TripStop): Partial<StopFormValues> {
  return {
    label: stop.label === STARTING_POINT_LABEL ? '' : stop.label,
    address: stop.address,
    startDate: stop.startDate,
    endDate: stop.endDate,
    checkInTime: stop.checkInTime || '',
    checkOutTime: stop.checkOutTime || '',
    note: stop.note || '',
    isStartPoint: stop.label === STARTING_POINT_LABEL,
    manualAddress: stop.manualEntry || false,
    sourceName: stop.source?.name || '',
    sourceUrl: stop.source?.url || '',
    sourceSiteType: stop.source?.siteType || '',
    location: stop.location || null,
    reservationStatus: stop.reservationStatus || '',
    confirmationNumber: stop.confirmationNumber || '',
    siteNumber: stop.siteNumber || '',
    contactPhone: stop.contactPhone || '',
    nightlyCost: stop.nightlyCost ? String(stop.nightlyCost) : '',
    actualGasCost: stop.actualGasCost ? String(stop.actualGasCost) : '',
    actualFoodCost: stop.actualFoodCost ? String(stop.actualFoodCost) : '',
    actualMiscCost: stop.actualMiscCost ? String(stop.actualMiscCost) : '',
  }
}

/** The first blocking problem with the drawer form, checked before any geocoding. */
export function findStopFormError(
  values: Partial<StopFormValues>,
): { message: string; field: StopFormErrorField } | null {
  if (!(values.address || '').trim()) {
    return { message: 'Add an address for this stop.', field: 'address' }
  }

  if (
    values.startDate &&
    values.endDate &&
    values.startDate > values.endDate
  ) {
    return { message: 'Arrival date must be on or before the departure date.', field: 'dates' }
  }

  // Validate check-out time is after check-in time on the same day
  if (
    values.checkInTime &&
    values.checkOutTime &&
    values.startDate &&
    values.startDate === values.endDate &&
    requiresCheckInOut(values.sourceSiteType)
  ) {
    if (values.checkOutTime <= values.checkInTime) {
      return { message: 'Check-out time must be after check-in time.', field: 'checkOutTime' }
    }
  }

  return null
}

function parseOptionalNumber(value?: string): number | undefined {
  if (!value || !value.trim()) {
    return undefined
  }

  const parsed = Number.parseFloat(value)
  if (!Number.isFinite(parsed)) {
    return undefined
  }

  return parsed
}

/** Stop fields built from the drawer form: the edit updates, or a new stop minus its id. */
export function buildStopFields(
  values: Partial<StopFormValues>,
  autoTitle: string,
  finalLocation: StopFormValues['location'] | undefined,
): Omit<TripStop, 'id' | 'distanceFromPreviousMeters' | 'estimatedFuelCost'> {
  const isStartingPoint = values.isStartPoint === true
  const typedLabel = (values.label || '').trim()
  const resolvedLabel = isStartingPoint
    ? STARTING_POINT_LABEL
    : typedLabel === '' || typedLabel === autoTitle
      ? deriveStopLabel(values.address || '')
      : typedLabel
  const resolvedStartDate = isStartingPoint
    ? values.endDate || ''
    : values.startDate || ''
  const resolvedNote = (values.note || '').trim().slice(0, STOP_NOTE_MAX_LENGTH)
  const trimmedSourceUrl = (values.sourceUrl || '').trim()
  const trimmedSiteType = (values.sourceSiteType || '').trim()
  const trimmedCheckInTime = (values.checkInTime || '').trim()
  const trimmedCheckOutTime = (values.checkOutTime || '').trim()
  const hasSourceDetails =
    Boolean(values.sourceName) ||
    Boolean(trimmedSourceUrl) ||
    Boolean(trimmedSiteType)
  const resolvedSourceName =
    values.sourceName || (hasSourceDetails ? 'Other' : '')

  return {
    label: resolvedLabel,
    address: (values.address || '').trim(),
    startDate: resolvedStartDate || '',
    endDate: values.endDate || '',
    checkInTime:
      trimmedCheckInTime && requiresCheckInOut(trimmedSiteType)
        ? trimmedCheckInTime
        : undefined,
    checkOutTime:
      trimmedCheckOutTime && requiresCheckInOut(trimmedSiteType)
        ? trimmedCheckOutTime
        : undefined,
    note: resolvedNote ? resolvedNote : undefined,
    manualEntry: values.manualAddress || undefined,
    source: resolvedSourceName
      ? {
          name: resolvedSourceName as TripStopSourceName,
          url: trimmedSourceUrl || undefined,
          siteType: trimmedSiteType || undefined,
        }
      : undefined,
    location: finalLocation ?? undefined,
    status: finalLocation ? 'ready' : 'idle',
    reservationStatus: (values.reservationStatus as 'reserved' | 'unreserved' | '') || undefined,
    confirmationNumber: (values.confirmationNumber || '').trim() || undefined,
    siteNumber: (values.siteNumber || '').trim() || undefined,
    contactPhone: (values.contactPhone || '').trim() || undefined,
    nightlyCost: parseOptionalNumber(values.nightlyCost),
    actualGasCost: parseOptionalNumber(values.actualGasCost),
    actualFoodCost: parseOptionalNumber(values.actualFoodCost),
    actualMiscCost: parseOptionalNumber(values.actualMiscCost),
  }
}
