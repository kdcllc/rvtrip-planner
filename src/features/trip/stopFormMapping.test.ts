import { describe, expect, it } from 'vitest'
import { STOP_NOTE_MAX_LENGTH } from '../../domain/trip/stopFields'
import type { TripStop } from '../../domain/trip/types'
import {
  EMPTY_STOP_FORM_VALUES,
  STARTING_POINT_LABEL,
  buildStopFields,
  findStopFormError,
  stopToFormValues,
} from './stopFormMapping'

const fullStop: TripStop = {
  id: 'stop-1',
  label: 'Lake camp',
  address: '1 Lake Rd, Bend, OR',
  startDate: '2027-05-01',
  endDate: '2027-05-03',
  checkInTime: '15:00',
  checkOutTime: '11:00',
  note: 'Gate code 42',
  manualEntry: true,
  source: { name: 'Other', url: 'https://example.com', siteType: 'RV Park' },
  location: { lat: 44.05, lng: -121.31 },
  status: 'ready',
  reservationStatus: 'reserved',
  confirmationNumber: 'ABC123',
  siteNumber: '12',
  contactPhone: '555-0100',
  nightlyCost: 45.5,
  actualGasCost: 80,
  actualFoodCost: 25.25,
  actualMiscCost: 5,
  distanceFromPreviousMeters: 1000,
  estimatedFuelCost: 12,
}

const legacyStop: TripStop = {
  id: 'stop-old',
  label: 'Old stop',
  address: 'Boise, ID',
  startDate: '2027-05-04',
  endDate: '2027-05-05',
  status: 'idle',
}

describe('EMPTY_STOP_FORM_VALUES', () => {
  it('is blank in every field', () => {
    const { manualAddress, location, ...text } = EMPTY_STOP_FORM_VALUES
    expect(manualAddress).toBe(false)
    expect(location).toBeNull()
    expect(Object.keys(text)).toHaveLength(18)
    expect(Object.values(text).every((value) => value === '')).toBe(true)
  })
})

describe('stopToFormValues', () => {
  it('maps every form-backed field of a full stop', () => {
    expect(stopToFormValues(fullStop)).toEqual({
      label: 'Lake camp',
      address: '1 Lake Rd, Bend, OR',
      startDate: '2027-05-01',
      endDate: '2027-05-03',
      checkInTime: '15:00',
      checkOutTime: '11:00',
      note: 'Gate code 42',
      isStartPoint: false,
      manualAddress: true,
      sourceName: 'Other',
      sourceUrl: 'https://example.com',
      sourceSiteType: 'RV Park',
      location: { lat: 44.05, lng: -121.31 },
      reservationStatus: 'reserved',
      confirmationNumber: 'ABC123',
      siteNumber: '12',
      contactPhone: '555-0100',
      nightlyCost: '45.5',
      actualGasCost: '80',
      actualFoodCost: '25.25',
      actualMiscCost: '5',
    })
  })

  it('fills blanks for a legacy stop without optional fields', () => {
    expect(stopToFormValues(legacyStop)).toEqual({
      ...EMPTY_STOP_FORM_VALUES,
      label: 'Old stop',
      address: 'Boise, ID',
      startDate: '2027-05-04',
      endDate: '2027-05-05',
      isStartPoint: false,
    })
  })

  it('blanks the reserved starting point label and flags the start point', () => {
    const values = stopToFormValues({ ...legacyStop, label: STARTING_POINT_LABEL })
    expect(values).toMatchObject({ label: '', isStartPoint: true })
  })
})

describe('buildStopFields', () => {
  it('builds a new stop from minimal input with trimmed address and derived label', () => {
    const fields = buildStopFields(
      { ...EMPTY_STOP_FORM_VALUES, address: '  Moab, UT  ' },
      '',
      undefined,
    )
    expect(fields).toEqual({
      label: 'Moab',
      address: 'Moab, UT',
      startDate: '',
      endDate: '',
      status: 'idle',
    })
  })

  it('re-derives an untouched auto title but keeps a typed one', () => {
    const address = 'Moab, UT'
    expect(buildStopFields({ label: 'Bend', address }, 'Bend', null).label).toBe('Moab')
    expect(buildStopFields({ label: ' Arches ', address }, 'Bend', null).label).toBe('Arches')
  })

  it('labels a starting point and uses the departure date as its start date', () => {
    const fields = buildStopFields(
      { isStartPoint: true, label: 'x', address: 'A', startDate: '2027-01-01', endDate: '2027-01-05' },
      '',
      null,
    )
    expect(fields).toMatchObject({
      label: STARTING_POINT_LABEL,
      startDate: '2027-01-05',
      endDate: '2027-01-05',
    })
  })

  it('drops check-in times for a site type without them', () => {
    const fields = buildStopFields(
      { sourceSiteType: 'Rest Area', checkInTime: '15:00', checkOutTime: '11:00' },
      '',
      null,
    )
    expect(fields.checkInTime).toBeUndefined()
    expect(fields.checkOutTime).toBeUndefined()
  })

  it('defaults the source name to Other when only details are given', () => {
    expect(buildStopFields({ sourceUrl: ' https://x.test ' }, '', null).source).toEqual({
      name: 'Other',
      url: 'https://x.test',
      siteType: undefined,
    })
  })

  it('omits unparseable costs and keeps the whole note', () => {
    const fields = buildStopFields(
      { nightlyCost: 'abc', actualGasCost: '  ', note: 'n'.repeat(STOP_NOTE_MAX_LENGTH + 5) },
      '',
      null,
    )
    expect(fields.nightlyCost).toBeUndefined()
    expect(fields.actualGasCost).toBeUndefined()
    expect(fields.note).toBe('n'.repeat(STOP_NOTE_MAX_LENGTH + 5))
  })

  it('round trips a full stop, omitting id and computed fields from the update', () => {
    const values = stopToFormValues(fullStop)
    const update = buildStopFields(values, '', values.location)
    const { id, distanceFromPreviousMeters, estimatedFuelCost, ...formBacked } = fullStop

    expect(update).toStrictEqual(formBacked)
    expect(update).not.toHaveProperty('id')
    expect(update).not.toHaveProperty('distanceFromPreviousMeters')
    expect(update).not.toHaveProperty('estimatedFuelCost')
    expect([id, distanceFromPreviousMeters, estimatedFuelCost]).toEqual(['stop-1', 1000, 12])
  })
})

describe('findStopFormError', () => {
  const sameDay = {
    address: 'A',
    startDate: '2027-01-01',
    endDate: '2027-01-01',
    checkInTime: '15:00',
    checkOutTime: '15:00',
    sourceSiteType: 'RV Park',
  }

  it('requires a non-blank address', () => {
    expect(findStopFormError({ address: '   ' })).toEqual({
      message: 'Add an address for this stop.',
      field: 'address',
    })
  })

  it('rejects an arrival after the departure', () => {
    expect(
      findStopFormError({ address: 'A', startDate: '2027-01-02', endDate: '2027-01-01' }),
    ).toEqual({ message: 'Arrival date must be on or before the departure date.', field: 'dates' })
  })

  it('rejects a same-day check-out at or before check-in', () => {
    expect(findStopFormError(sameDay)).toEqual({
      message: 'Check-out time must be after check-in time.',
      field: 'checkOutTime',
    })
  })

  it('accepts later check-outs, multi-day stays and site types without times', () => {
    expect(findStopFormError({ ...sameDay, checkOutTime: '16:00' })).toBeNull()
    expect(findStopFormError({ ...sameDay, endDate: '2027-01-02' })).toBeNull()
    expect(findStopFormError({ ...sameDay, sourceSiteType: 'Rest Area' })).toBeNull()
  })
})

describe('zero costs', () => {
  const costs = { nightlyCost: 0, actualGasCost: 0, actualFoodCost: 0, actualMiscCost: 0 }

  it('keeps 0 through edit and save', () => {
    const values = stopToFormValues({ ...fullStop, ...costs })
    expect(values).toMatchObject({
      nightlyCost: '0',
      actualGasCost: '0',
      actualFoodCost: '0',
      actualMiscCost: '0',
    })
    expect(buildStopFields(values, '', values.location)).toMatchObject(costs)
  })
})
