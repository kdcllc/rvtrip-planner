import { useCallback, useState } from 'react'
import type { Trip } from '../../domain/trip/types'
import { createNewTrip } from '../../services/storage/tripStorage'
import type { useTripExports } from './useTripExports'
import type { useTripsPersistence } from './useTripsPersistence'

type Params = Pick<
  ReturnType<typeof useTripsPersistence>,
  'setTripsState' | 'recordTripDelete' | 'importIntoAccount'
> &
  Pick<ReturnType<typeof useTripExports>, 'setImportError' | 'setImportStatus'> & {
    resetFocus: () => void
    resetWeather: () => void
  }

export function useTripActions({
  setTripsState,
  recordTripDelete,
  importIntoAccount,
  resetFocus,
  resetWeather,
  setImportError,
  setImportStatus,
}: Params) {
  const [pendingDeleteTripId, setPendingDeleteTripId] = useState<string | null>(null)

  // Import file trips into the account (database), then merge them into local state.
  const handleImportTrips = useCallback(
    async (trips: Trip[]): Promise<{ ok: true } | { ok: false; error: string }> => {
      const result = await importIntoAccount(trips)
      if (!result.ok) return result
      const { added, skippedCount, markSaved } = result
      if (added.length > 0) {
        setTripsState((prev) => {
          const known = new Set(prev.trips.map((trip) => trip.id))
          const fresh = added.filter((trip) => !known.has(trip.id))
          return { trips: [...prev.trips, ...fresh], currentTripId: added[0].id }
        })
        markSaved?.()
        resetWeather()
        resetFocus()
      }
      setImportError('')
      setImportStatus(
        `Imported ${added.length} trip${added.length === 1 ? '' : 's'}.` +
          (skippedCount > 0 ? ` ${skippedCount} already in your account ${skippedCount === 1 ? 'was' : 'were'} skipped.` : ''),
      )
      return { ok: true }
    },
    [importIntoAccount, resetFocus, resetWeather, setImportError, setImportStatus, setTripsState],
  )

  const handleSelectTrip = useCallback((tripId: string) => {
    setTripsState((prev) => ({
      ...prev,
      currentTripId: tripId,
    }))
    // Clear weather when switching trips - it will refetch for the new trip
    resetWeather()
    // Clear selection and current stop when switching trips
    resetFocus()
  }, [resetFocus, resetWeather, setTripsState])

  const handleCreateTrip = useCallback((name: string) => {
    const newTrip = createNewTrip(name)
    setTripsState((prev) => ({
      trips: [...prev.trips, newTrip],
      currentTripId: newTrip.id,
    }))
    // Clear weather for new trip
    resetWeather()
    // Clear selection and current stop for new trip
    resetFocus()
  }, [resetFocus, resetWeather, setTripsState])

  const handleRequestDeleteTrip = useCallback((tripId: string) => {
    setPendingDeleteTripId(tripId)
  }, [])

  const handleRenameTrip = useCallback((tripId: string, newName: string) => {
    setTripsState((prev) => {
      const tripIndex = prev.trips.findIndex((t) => t.id === tripId)
      if (tripIndex === -1) return prev

      const updatedTrips = [...prev.trips]
      updatedTrips[tripIndex] = {
        ...updatedTrips[tripIndex],
        name: newName,
        updatedAt: new Date().toISOString(),
      }

      return {
        ...prev,
        trips: updatedTrips,
      }
    })
  }, [setTripsState])

  const handleConfirmDeleteTrip = useCallback(() => {
    if (!pendingDeleteTripId) return

    recordTripDelete(pendingDeleteTripId)

    setTripsState((prev) => {
      const remainingTrips = prev.trips.filter((t) => t.id !== pendingDeleteTripId)
      if (remainingTrips.length === 0) {
        return {
          trips: [],
          currentTripId: null,
        }
      }

      const newCurrentTripId =
        prev.currentTripId === pendingDeleteTripId ? remainingTrips[0].id : prev.currentTripId

      return {
        trips: remainingTrips,
        currentTripId: newCurrentTripId,
      }
    })
    // Clear weather when deleting trip
    resetWeather()
    // Clear selection and current stop when deleting trip
    resetFocus()
    // Close the modal
    setPendingDeleteTripId(null)
  }, [pendingDeleteTripId, recordTripDelete, resetFocus, resetWeather, setTripsState])

  const handleCancelDeleteTrip = useCallback(() => {
    setPendingDeleteTripId(null)
  }, [])

  return {
    pendingDeleteTripId,
    handleSelectTrip,
    handleCreateTrip,
    handleRenameTrip,
    handleRequestDeleteTrip,
    handleCancelDeleteTrip,
    handleConfirmDeleteTrip,
    handleImportTrips,
  }
}
