import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Trip, TripStop, TripsState } from '../../domain/trip/types'
import { downloadICalendar, generateICalendar } from '../../services/calendar/calendarService'
import { downloadTripPdf } from '../../services/print/printTripPdf'
import { buildTripFilePayload, buildTripsBackupPayload } from '../../services/tripFile/tripFile'
import { useTripExports } from './useTripExports'
import type { useTripTotals } from './useTripTotals'

vi.mock('../../services/tripFile/tripFile', () => ({
  buildTripFilePayload: vi.fn(() => ({})),
  buildTripsBackupPayload: vi.fn(() => ({})),
  createTripFileName: vi.fn((t: { id: string }) => `${t.id}.json`),
  createBackupFileName: vi.fn(() => 'backup.json'),
}))
vi.mock('../../services/calendar/calendarService', () => ({
  generateICalendar: vi.fn(() => 'ICS'),
  downloadICalendar: vi.fn(),
}))
vi.mock('../../services/print/printTripPdf', () => ({ downloadTripPdf: vi.fn() }))

const stops = ['a', 'b'].map(
  (id) =>
    ({ id, label: id, address: id, startDate: '2026-06-01', endDate: '2026-06-02' }) as TripStop,
)
const TRIP = { id: 't1', name: 'West', stops } as Trip
const OTHER = { id: 't2', name: 'East', stops: [] } as unknown as Trip
const STATE: TripsState = { trips: [TRIP, OTHER], currentTripId: 't1' }
const TOTALS = {
  tripTotalFuelCost: 75,
  tripTotalAccommodationCost: 110,
} as ReturnType<typeof useTripTotals>
const NONE = new Set<string>()
const WEATHER = {}

const setup = (over: { currentTrip?: Trip | null; selected?: Set<string> } = {}) =>
  renderHook(() =>
    useTripExports({
      tripsState: STATE,
      currentTrip: over.currentTrip === undefined ? TRIP : over.currentTrip,
      selectedStopIds: over.selected ?? NONE,
      weatherByStopId: WEATHER,
      totals: TOTALS,
    }),
  )

let downloads: string[]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(downloadTripPdf).mockResolvedValue(undefined)
  downloads = []
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push(this.download)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useTripExports', () => {
  it('exports the current trip as a file', () => {
    const { result } = setup()
    act(() => result.current.exportTrips())
    expect(buildTripFilePayload).toHaveBeenCalledWith(TRIP)
    expect(downloads).toEqual(['t1.json'])
  })

  it('downloads a chosen trip and ignores an unknown id', () => {
    const { result } = setup()
    act(() => result.current.handleDownloadTrip('missing'))
    act(() => result.current.handleDownloadTrip('t2'))
    expect(buildTripFilePayload).toHaveBeenCalledWith(OTHER)
    expect(downloads).toEqual(['t2.json'])
  })

  it('exports all trips as a backup', () => {
    const { result } = setup()
    act(() => result.current.exportAllTrips())
    expect(buildTripsBackupPayload).toHaveBeenCalledWith(STATE.trips)
    expect(downloads).toEqual(['backup.json'])
  })

  it('sets an error and downloads nothing without a current trip', async () => {
    const { result } = setup({ currentTrip: null })
    act(() => result.current.exportTrips())
    expect(result.current.importError).toBe('No trip to export. Create a trip first.')
    act(() => result.current.exportCalendar())
    await act(() => result.current.exportTripPdf())
    expect(result.current.printError).toBe('No trip to print. Create a trip first.')
    expect(downloads).toEqual([])
    expect(downloadICalendar).not.toHaveBeenCalled()
    expect(downloadTripPdf).not.toHaveBeenCalled()
  })

  it('exports only the selected stops to the calendar', () => {
    const { result } = setup({ selected: new Set(['b']) })
    act(() => result.current.exportCalendar())
    expect(generateICalendar).toHaveBeenCalledWith([stops[1]], 'West')
    expect(downloadICalendar).toHaveBeenCalledWith('ICS', expect.stringMatching(/^trip-West-/))
    expect(result.current.importStatus).toBe('Exported 1 stop to calendar')
  })

  it('reports a calendar export failure', () => {
    vi.mocked(generateICalendar).mockImplementationOnce(() => {
      throw new Error('bad date')
    })
    const { result } = setup()
    act(() => result.current.exportCalendar())
    expect(result.current.importError).toBe('Failed to export calendar: bad date')
    expect(result.current.importStatus).toBe('')
  })

  it('exports the PDF with trip data and totals, toggling isExportingPdf', async () => {
    let finish!: () => void
    vi.mocked(downloadTripPdf).mockReturnValue(new Promise<void>((r) => (finish = r)))
    const { result } = setup()
    let pending!: Promise<void>
    act(() => {
      pending = result.current.exportTripPdf()
    })
    expect(result.current.isExportingPdf).toBe(true)
    await act(async () => {
      finish()
      await pending
    })
    expect(result.current.isExportingPdf).toBe(false)
    expect(result.current.printStatus).toBe('Saved PDF for 2 stops')
    expect(downloadTripPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        tripName: 'West', totalFuelCost: 75, totalAccommodationCost: 110,
      }),
      { fileName: expect.stringMatching(/^trip-West-.*\.pdf$/) },
    )
  })

  it('reports a PDF failure and resets isExportingPdf', async () => {
    vi.mocked(downloadTripPdf).mockRejectedValueOnce(new Error('no canvas'))
    const { result } = setup()
    await act(() => result.current.exportTripPdf())
    expect(result.current.printError).toBe('Failed to export PDF: no canvas')
    expect(result.current.isExportingPdf).toBe(false)
  })
})
