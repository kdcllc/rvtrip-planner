import type { StopFormValues } from './StopFormFields'

export const NOTE_WARN_THRESHOLD = 50

export const hasText = (value: string | undefined) => (value || '').trim() !== ''

const formatMoney = (value: string | undefined) => {
  const parsed = Number.parseFloat(value || '')
  if (!Number.isFinite(parsed)) {
    return ''
  }
  return `$${Number.isInteger(parsed) ? parsed : parsed.toFixed(2)}`
}

export const staySummary = (values: Partial<StopFormValues>) => {
  const parts: string[] = []
  if (values.reservationStatus === 'reserved') {
    parts.push('Reserved')
  }
  const nightly = formatMoney(values.nightlyCost)
  if (nightly) {
    parts.push(`${nightly}/night`)
  }
  if (parts.length === 0) {
    const fallback = values.sourceName || values.sourceSiteType
    if (fallback) {
      parts.push(fallback)
    }
  }
  return parts.join(' · ')
}

export const hasStayData = (values: Partial<StopFormValues>) =>
  Boolean(values.sourceName) ||
  hasText(values.sourceUrl) ||
  hasText(values.sourceSiteType) ||
  hasText(values.nightlyCost) ||
  hasText(values.confirmationNumber) ||
  hasText(values.siteNumber) ||
  hasText(values.contactPhone) ||
  values.reservationStatus === 'reserved'

export const hasActualCosts = (values: Partial<StopFormValues>) =>
  hasText(values.actualGasCost) ||
  hasText(values.actualFoodCost) ||
  hasText(values.actualMiscCost)
