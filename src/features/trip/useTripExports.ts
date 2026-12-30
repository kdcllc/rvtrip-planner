import { useCallback, useState } from 'react'
import type { Trip, TripsState } from '../../domain/trip/types'
import type { TripPrintData } from '../../domain/trip/print'
import {
  generateICalendar,
  downloadICalendar,
} from '../../services/calendar/calendarService'
import { downloadTripPdf } from '../../services/print/printTripPdf'
import {
  buildTripFilePayload,
  buildTripsBackupPayload,
  createBackupFileName,
  createTripFileName,
} from '../../services/tripFile/tripFile'
import { buildTripPrintStops, calculateTotalDistanceMeters } from '../../utils/print'
import type { useStopWeather } from '../weather/useStopWeather'
import type { useTripTotals } from './useTripTotals'

const downloadJsonFile = (payload: unknown, fileName: string) => {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

type Params = {
  tripsState: TripsState
  currentTrip: Trip | null | undefined
  selectedStopIds: Set<string>
  weatherByStopId: ReturnType<typeof useStopWeather>['weatherByStopId']
  totals: ReturnType<typeof useTripTotals>
}

export function useTripExports({
  tripsState,
  currentTrip,
  selectedStopIds,
  weatherByStopId,
  totals,
}: Params) {
  const {
    tripTotalFuelCost,
    tripTotalAccommodationCost,
    tripTotalActualCost,
    tripTotalActualGasCost,
    tripTotalActualFoodCost,
    tripTotalActualMiscCost,
    tripFuelDelta,
  } = totals
  const [showImportModal, setShowImportModal] = useState(false)
  const [showAccessRequests, setShowAccessRequests] = useState(false)
  const [importError, setImportError] = useState('')
  const [importStatus, setImportStatus] = useState('')
  const [printError, setPrintError] = useState('')
  const [printStatus, setPrintStatus] = useState('')
  const [isExportingPdf, setIsExportingPdf] = useState(false)

  const exportTrips = useCallback(() => {
    setImportError('')
    setImportStatus('')

    if (!currentTrip) {
      setImportError('No trip to export. Create a trip first.')
      return
    }

    downloadJsonFile(buildTripFilePayload(currentTrip), createTripFileName(currentTrip))
  }, [currentTrip])

  const exportAllTrips = useCallback(() => {
    setImportError('')
    setImportStatus('')
    if (tripsState.trips.length === 0) return
    downloadJsonFile(buildTripsBackupPayload(tripsState.trips), createBackupFileName())
  }, [tripsState.trips])

  const handleDownloadTrip = useCallback(
    (tripId: string) => {
      const trip = tripsState.trips.find((t) => t.id === tripId)
      if (!trip) return
      downloadJsonFile(buildTripFilePayload(trip), createTripFileName(trip))
    },
    [tripsState.trips],
  )

  const exportCalendar = useCallback(() => {
    setImportError('')
    setImportStatus('')

    if (!currentTrip) {
      setImportError('No trip to export. Create a trip first.')
      return
    }

    // Determine which stops to export: selected if any, otherwise all
    const stopsToExport =
      selectedStopIds.size > 0
        ? currentTrip.stops.filter((stop) => selectedStopIds.has(stop.id))
        : currentTrip.stops

    if (stopsToExport.length === 0) {
      setImportError('No stops to export.')
      return
    }

    try {
      const icalContent = generateICalendar(stopsToExport, currentTrip.name)
      const dateStamp = new Date().toISOString().slice(0, 10)
      const filename = `trip-${currentTrip.name}-${dateStamp}`
      downloadICalendar(icalContent, filename)
      setImportStatus(
        `Exported ${stopsToExport.length} stop${stopsToExport.length === 1 ? '' : 's'} to calendar`
      )
      setTimeout(() => setImportStatus(''), 3000)
    } catch (error) {
      setImportError(
        `Failed to export calendar: ${error instanceof Error ? error.message : 'Unknown error'}`
      )
    }
  }, [currentTrip, selectedStopIds])

  const exportTripPdf = useCallback(async () => {
    if (isExportingPdf) {
      return
    }

    setPrintError('')
    setPrintStatus('')

    if (!currentTrip) {
      setPrintError('No trip to print. Create a trip first.')
      return
    }

    const stopsToPrint =
      selectedStopIds.size > 0
        ? currentTrip.stops.filter((stop) => selectedStopIds.has(stop.id))
        : currentTrip.stops

    if (stopsToPrint.length === 0) {
      setPrintError('No stops to print.')
      return
    }

    setIsExportingPdf(true)

    try {
      const printStops = buildTripPrintStops(stopsToPrint, weatherByStopId)
      const totalDistanceMeters = calculateTotalDistanceMeters(printStops)
      const selectionNote =
        selectedStopIds.size > 0
          ? `Selected ${stopsToPrint.length} of ${currentTrip.stops.length} stops`
          : undefined

      const printData: TripPrintData = {
        tripName: currentTrip.name,
        exportedAt: new Date().toISOString(),
        selectionNote,
        stops: printStops,
        totalDistanceMeters,
        totalFuelCost: tripTotalFuelCost,
        totalAccommodationCost: tripTotalAccommodationCost,
        totalActualCost: tripTotalActualCost,
        totalActualGasCost: tripTotalActualGasCost,
        totalActualFoodCost: tripTotalActualFoodCost,
        totalActualMiscCost: tripTotalActualMiscCost,
        totalFuelDelta: tripFuelDelta,
      }

      const dateStamp = new Date().toISOString().slice(0, 10)
      const filename = `trip-${currentTrip.name}-${dateStamp}.pdf`
      await downloadTripPdf(printData, { fileName: filename })

      setPrintStatus(
        `Saved PDF for ${stopsToPrint.length} stop${stopsToPrint.length === 1 ? '' : 's'}`
      )
      setTimeout(() => setPrintStatus(''), 3000)
    } catch (error) {
      setPrintError(
        `Failed to export PDF: ${error instanceof Error ? error.message : 'Unknown error'}`
      )
    } finally {
      setIsExportingPdf(false)
    }
  }, [
    currentTrip,
    isExportingPdf,
    selectedStopIds,
    weatherByStopId,
    tripTotalFuelCost,
    tripTotalAccommodationCost,
    tripTotalActualCost,
    tripTotalActualGasCost,
    tripTotalActualFoodCost,
    tripTotalActualMiscCost,
    tripFuelDelta,
  ])

  return {
    showImportModal,
    setShowImportModal,
    showAccessRequests,
    setShowAccessRequests,
    importError,
    setImportError,
    importStatus,
    setImportStatus,
    printError,
    printStatus,
    isExportingPdf,
    exportTrips,
    exportAllTrips,
    handleDownloadTrip,
    exportCalendar,
    exportTripPdf,
  }
}
