import { describe, expect, it } from 'vitest'
import type { Campground } from '@contract/campground'
import { bookingLink, bookingNote } from './bookingLinks'

const base: Campground = {
  id: 'nc:x',
  name: 'X',
  lat: 35,
  lng: -80,
  source: 'state-park',
  sources: ['state-park'],
}
const nc = { ...base, bookingWindow: { monthsAhead: 6, maxNights: 14 } }
const today = '2027-01-01'

describe('bookingLink', () => {
  it('prefers the booking URL, then recreation.gov, then the website', () => {
    const websiteUrl = 'https://site.example'
    expect(bookingLink({ ...base, bookingUrl: 'https://b.example', websiteUrl })).toBe('https://b.example')
    expect(bookingLink({ ...base, id: 'ridb:9', websiteUrl })).toBe(
      'https://www.recreation.gov/camping/campgrounds/9',
    )
    expect(bookingLink({ ...base, websiteUrl })).toBe(websiteUrl)
    expect(bookingLink(base)).toBeNull()
  })
})

describe('bookingNote', () => {
  const warning = 'Warning: your arrival date is not open yet'

  it('warns when arrival is 7 months ahead of the 6-month window', () => {
    const note = bookingNote(nc, '2027-08-01', '2027-08-03', today)
    expect(note).toBe(`2 nights. Bookings open 6 months ahead. ${warning}`)
  })

  it('states the window without warning on the last open day', () => {
    expect(bookingNote(nc, '2027-07-01', '2027-07-02', today)).toBe(
      '1 night. Bookings open 6 months ahead',
    )
  })

  it('clamps the window to the end of a shorter month', () => {
    expect(bookingNote(nc, '2027-02-28', undefined, '2026-08-31')).not.toContain(warning)
    expect(bookingNote(nc, '2027-03-01', undefined, '2026-08-31')).toContain(warning)
  })

  it('warns about 15 nights but not 14', () => {
    expect(bookingNote(nc, '2027-02-01', '2027-02-16', today)).toContain(
      'Warning: Max 14 nights per stay',
    )
    expect(bookingNote(nc, '2027-02-01', '2027-02-15', today)).not.toContain('Max 14')
  })

  it('is empty with no window and no dates', () => {
    expect(bookingNote(base, undefined, undefined, today)).toBe('')
  })
})
