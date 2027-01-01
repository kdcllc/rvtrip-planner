/**
 * Format distance in meters to a human-readable string
 */
export const formatDistance = (meters?: number): string => {
  if (meters === undefined || Number.isNaN(meters)) {
    return 'N/A'
  }
  const miles = meters / 1609.344
  if (miles < 0.1) {
    return `${Math.round(meters)} m`
  }
  return `${miles.toFixed(1)} mi`
}

/** Drive time in seconds, e.g. "45 min", "2 h 40 min" or "3 h"; '' when unknown. */
export function formatDuration(seconds?: number): string
/** Provider format (e.g. "3600s"), used by the map route labels. */
export function formatDuration(duration: string): string
export function formatDuration(value?: number | string): string {
  if (typeof value === 'string') return formatProviderDuration(value)
  if (value === undefined || Number.isNaN(value) || value < 0) return ''
  const totalMinutes = Math.round(value / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return `${minutes} min`
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`
}

const formatProviderDuration = (duration: string): string => {
  if (!duration) {
    return 'N/A'
  }
  const match = duration.match(/(\d+)s/)
  if (!match) {
    return duration
  }
  const totalSeconds = Number(match[1])
  const totalMinutes = Math.round(totalSeconds / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours >= 24) {
    const days = Math.floor(hours / 24)
    const remHours = hours % 24
    return `${days}d ${remHours}h`
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`
  }
  return `${minutes}m`
}
