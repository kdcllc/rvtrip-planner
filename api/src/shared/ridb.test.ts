import { describe, expect, it, vi } from 'vitest'
import {
  campsiteSummary,
  RidbRateLimitedError,
  RidbUnauthorizedError,
  RidbUnavailableError,
  searchFacilities,
} from './ridb'

const KEY = 'secret-ridb-key'
const SEARCH = { lat: 38.5, lng: -109.5, radiusMi: 25 }

const reply = (body: unknown, status = 200) =>
  vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }))

const facility = (extra: Record<string, unknown> = {}) => ({
  FacilityID: '232000',
  FacilityName: 'DEVILS GARDEN',
  FacilityTypeDescription: 'Campground',
  FacilityLatitude: 38.78,
  FacilityLongitude: -109.59,
  Reservable: true,
  FacilityPhone: '435-719-2299',
  FACILITYADDRESS: [{ AddressStateCode: 'ut' }],
  ...extra,
})

describe('searchFacilities', () => {
  it('maps a fixture to campgrounds and sends the key only in a header', async () => {
    const fetchImpl = reply({
      RECDATA: [
        facility(),
        facility({ FacilityID: 2, FacilityName: 'McDowell Camp', Reservable: false, FacilityPhone: '', FACILITYADDRESS: [] }),
        facility({ FacilityID: 3, FacilityTypeDescription: 'Ticket Facility' }),
        facility({ FacilityID: 4, FacilityLatitude: 0, FacilityLongitude: 0 }),
      ],
    })
    const result = await searchFacilities(SEARCH, KEY, fetchImpl as never)
    expect(result).toEqual([
      {
        id: 'ridb:232000',
        name: 'Devils Garden',
        lat: 38.78,
        lng: -109.59,
        source: 'ridb',
        sources: ['ridb'],
        state: 'UT',
        reservable: true,
        bookingUrl: 'https://www.recreation.gov/camping/campgrounds/232000',
        phone: '435-719-2299',
      },
      {
        id: 'ridb:2',
        name: 'McDowell Camp',
        lat: 38.78,
        lng: -109.59,
        source: 'ridb',
        sources: ['ridb'],
        reservable: false,
      },
    ])
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).not.toContain(KEY)
    expect(new URL(url).searchParams.get('radius')).toBe('25')
    expect((init?.headers as Record<string, string>).apikey).toBe(KEY)
  })

  it('returns [] for an empty page', async () => {
    expect(await searchFacilities(SEARCH, KEY, reply({ RECDATA: [] }) as never)).toEqual([])
  })

  const timeout = vi.fn(async () => {
    throw new DOMException(`timed out ${KEY}`, 'TimeoutError')
  })

  it.each([
    ['429', reply({}, 429), RidbRateLimitedError],
    ['401', reply({}, 401), RidbUnauthorizedError],
    ['403', reply({}, 403), RidbUnauthorizedError],
    ['500', reply({}, 500), RidbUnavailableError],
    ['a timeout', timeout, RidbUnavailableError],
    ['a malformed body', reply({ nope: 1 }), RidbUnavailableError],
    ['invalid JSON', vi.fn(async () => new Response('<html>')), RidbUnavailableError],
  ])('maps %s to a typed error without the key', async (_, fetchImpl, type) => {
    const error = await searchFacilities(SEARCH, KEY, fetchImpl as never).then(
      () => null,
      (e: Error) => e,
    )
    expect(error).toBeInstanceOf(type)
    expect(`${error?.message} ${error?.stack} ${String(error?.cause)}`).not.toContain(KEY)
  })
})

describe('campsiteSummary', () => {
  const attr = (AttributeName: string, AttributeValue: string) => ({ AttributeName, AttributeValue })

  it('takes the longest RV length and the best hookups across sites', async () => {
    const result = await campsiteSummary(
      '1',
      KEY,
      reply({
        RECDATA: [
          { ATTRIBUTES: [attr('Max Vehicle Length', '30'), attr('Electricity Hookup', '50 amp')] },
          {
            ATTRIBUTES: [attr('Electric Hookup', 'Yes'), attr('Water Hookup', 'Yes')],
            PERMITTEDEQUIPMENT: [
              { EquipmentName: 'Fifth Wheel', MaxLength: 42 },
              { EquipmentName: 'Tent', MaxLength: 99 },
            ],
          },
        ],
      }) as never,
    )
    expect(result).toEqual({ rvMaxLengthFt: 42, hookups: 'water-electric' })
  })

  it.each([
    ['full', [attr('Full Hookup', 'Yes')]],
    ['full', [attr('Electric Hookup', 'y'), attr('Water Hookup', 'y'), attr('Sewer Hookup', 'y')]],
    ['electric', [attr('Electric Hookup', '30')]],
    ['none', [attr('Electric Hookup', 'No')]],
  ])('reports %s hookups', async (hookups, ATTRIBUTES) => {
    const result = await campsiteSummary('1', KEY, reply({ RECDATA: [{ ATTRIBUTES }] }) as never)
    expect(result).toEqual({ hookups })
  })

  it('says nothing when sites have no attributes', async () => {
    expect(await campsiteSummary('1', KEY, reply({ RECDATA: [{}] }) as never)).toEqual({})
  })

  it('maps a 429 to the rate-limit error', async () => {
    await expect(campsiteSummary('1', KEY, reply({}, 429) as never)).rejects.toBeInstanceOf(
      RidbRateLimitedError,
    )
  })
})
