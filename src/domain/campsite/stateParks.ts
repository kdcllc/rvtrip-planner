// Curated South Carolina and North Carolina state parks with RV or trailer campsites.
// Provenance: _memory/work/goals/campsite-search-v1/state-parks-sources.md
import type { Campground } from '@contract/campground'

type ParkDetails = Pick<Campground, 'hookups' | 'rvMaxLengthFt'>

function scPark(
  slug: string,
  name: string,
  lat: number,
  lng: number,
  details: ParkDetails,
): Campground {
  return {
    id: `sc:${slug}`,
    name,
    lat,
    lng,
    source: 'state-park',
    sources: ['state-park'],
    operator: 'South Carolina State Parks',
    state: 'SC',
    ...details,
    bookingUrl: `https://reserve.southcarolinaparks.com/${slug}/camping`,
    websiteUrl: `https://southcarolinaparks.com/${slug}`,
    bookingWindow: { monthsAhead: 13 },
  }
}

function ncPark(
  parkCode: string,
  pageSlug: string,
  name: string,
  parkId: number,
  lat: number,
  lng: number,
  details: ParkDetails = {},
): Campground {
  return {
    id: `nc:${parkCode}`,
    name,
    lat,
    lng,
    source: 'state-park',
    sources: ['state-park'],
    operator: 'North Carolina State Parks',
    state: 'NC',
    ...details,
    bookingUrl: `https://northcarolinastateparks.reserveamerica.com/unifSearchInterface.do?interface=checkcamp&contractCode=NC&parkId=${parkId}`,
    websiteUrl: `https://www.ncparks.gov/state-parks/${pageSlug}`,
    bookingWindow: { monthsAhead: 6, maxNights: 14 },
  }
}

export const SC_STATE_PARKS: readonly Campground[] = [
  scPark('aiken', 'Aiken State Park', 33.5488, -81.4861, { hookups: 'full', rvMaxLengthFt: 35 }),
  scPark('andrew-jackson', 'Andrew Jackson State Park', 34.8403, -80.8062, { hookups: 'full', rvMaxLengthFt: 36 }),
  scPark('baker-creek', 'Baker Creek State Park', 33.8921, -82.3565, { hookups: 'full' }),
  scPark('barnwell', 'Barnwell State Park', 33.3314, -81.3034, { hookups: 'full', rvMaxLengthFt: 36 }),
  scPark('calhoun-falls', 'Calhoun Falls State Park', 34.1065, -82.6187, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
  scPark('cheraw', 'Cheraw State Park', 34.625, -79.9169, { hookups: 'full', rvMaxLengthFt: 40 }),
  scPark('chester', 'Chester State Park', 34.6767, -81.24, { hookups: 'full', rvMaxLengthFt: 33 }),
  scPark('colleton', 'Colleton State Park', 33.0627, -80.6164, { hookups: 'full', rvMaxLengthFt: 40 }),
  scPark('croft', 'Croft State Park', 34.8786, -81.8464, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
  scPark('devils-fork', 'Devils Fork State Park', 34.9587, -82.9544, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
  scPark('dreher-island', 'Dreher Island State Park', 34.0958, -81.4151, { hookups: 'water-electric', rvMaxLengthFt: 45 }),
  scPark('edisto-beach', 'Edisto Beach State Park', 32.5074, -80.3103, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
  scPark('givhans-ferry', 'Givhans Ferry State Park', 33.0354, -80.3744, { hookups: 'full', rvMaxLengthFt: 40 }),
  scPark('h-cooper-black', 'H. Cooper Black Jr. Memorial Field Trial and Recreation Area', 34.5665, -79.9247, { hookups: 'full' }),
  scPark('hamilton-branch', 'Hamilton Branch State Park', 33.7514, -82.2113, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
  scPark('hickory-knob', 'Hickory Knob State Park', 33.8843, -82.4193, { hookups: 'water-electric' }),
  scPark('hunting-island', 'Hunting Island State Park', 32.3519, -80.4634, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
  scPark('huntington-beach', 'Huntington Beach State Park', 33.5132, -79.0623, { hookups: 'full', rvMaxLengthFt: 40 }),
  scPark('keowee-toxaway', 'Keowee-Toxaway State Park', 34.9245, -82.8859, { hookups: 'full', rvMaxLengthFt: 40 }),
  scPark('kings-mountain', 'Kings Mountain State Park', 35.1498, -81.3491, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
  scPark('lake-greenwood', 'Lake Greenwood State Park', 34.1932, -81.956, { hookups: 'full', rvMaxLengthFt: 40 }),
  scPark('lake-hartwell', 'Lake Hartwell State Park', 34.4941, -83.0339, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
  scPark('lake-wateree', 'Lake Wateree State Park', 34.4327, -80.8614, { hookups: 'full', rvMaxLengthFt: 40 }),
  scPark('lee', 'Lee State Park', 34.2117, -80.1989, { hookups: 'full', rvMaxLengthFt: 36 }),
  scPark('little-pee-dee', 'Little Pee Dee State Park', 34.3251, -79.2818, { hookups: 'full' }),
  scPark('myrtle-beach', 'Myrtle Beach State Park', 33.6506, -78.9311, { hookups: 'full', rvMaxLengthFt: 40 }),
  scPark('oconee', 'Oconee State Park', 34.8645, -83.1014, { hookups: 'full' }),
  scPark('paris-mountain', 'Paris Mountain State Park', 34.942, -82.3902, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
  scPark('poinsett', 'Poinsett State Park', 33.805, -80.5391, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
  scPark('sadlers-creek', 'Sadlers Creek State Park', 34.4212, -82.8233, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
  scPark('santee', 'Santee State Park', 33.5214, -80.4911, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
  scPark('sesqui', 'Sesquicentennial State Park', 34.0881, -80.9053, { hookups: 'full' }),
  scPark('table-rock', 'Table Rock State Park', 35.0365, -82.7139, { hookups: 'water-electric', rvMaxLengthFt: 40 }),
]

export const NC_STATE_PARKS: readonly Campground[] = [
  ncPark('cabe', 'carolina-beach-state-park', 'Carolina Beach State Park', 552806, 34.0472, -77.9066, { hookups: 'full' }),
  ncPark('clne', 'cliffs-neuse-state-park', 'Cliffs of the Neuse State Park', 552807, 35.241, -77.8879, { hookups: 'full' }),
  ncPark('fala', 'falls-lake-state-recreation-area', 'Falls Lake State Recreation Area', 552902, 36.0116, -78.6888, { hookups: 'water-electric' }),
  ncPark('gocr', 'goose-creek-state-park', 'Goose Creek State Park', 552810, 35.4818, -76.9014, { hookups: 'full' }),
  ncPark('gorg', 'gorges-state-park', 'Gorges State Park', 552865, 35.096, -82.951, { hookups: 'full' }),
  ncPark('habe', 'hammocks-beach-state-park', 'Hammocks Beach State Park', 552811, 34.671, -77.1429, { hookups: 'full' }),
  ncPark('haro', 'hanging-rock-state-park', 'Hanging Rock State Park', 552854, 36.4119, -80.2541, { hookups: 'none' }),
  ncPark('jone', 'jones-lake-state-park', 'Jones Lake State Park', 552832, 34.6827, -78.5954, { hookups: 'full' }),
  ncPark('jord', 'jordan-lake-state-recreation-area', 'Jordan Lake State Recreation Area', 552903, 35.7355, -79.0165, { hookups: 'water-electric' }),
  ncPark('kela', 'kerr-lake-state-recreation-area', 'Kerr Lake State Recreation Area', 552904, 36.4411, -78.3688, { hookups: 'water-electric' }),
  ncPark('lano', 'lake-norman-state-park', 'Lake Norman State Park', 552853, 35.6725, -80.9325, { hookups: 'full' }),
  ncPark('memo', 'medoc-mountain-state-park', 'Medoc Mountain State Park', 552834, 36.2639, -77.8883, { hookups: 'full' }),
  ncPark('memi', 'merchants-millpond-state-park', 'Merchants Millpond State Park', 552813, 36.4371, -76.7016),
  ncPark('momo', 'morrow-mountain-state-park', 'Morrow Mountain State Park', 552856, 35.3737, -80.0735, { hookups: 'electric' }),
  ncPark('neri', 'new-river-state-park', 'New River State Park', 552859, 36.4676, -81.3403, { hookups: 'full' }),
  ncPark('pett', 'pettigrew-state-park', 'Pettigrew State Park', 552814, 35.7889, -76.4038, { hookups: 'none' }),
  ncPark('pimo', 'pilot-mountain-state-park', 'Pilot Mountain State Park', 552860, 36.3408, -80.461, { hookups: 'none' }),
  ncPark('raro', 'raven-rock-state-park', 'Raven Rock State Park', 552835, 35.4597, -78.9127, { hookups: 'full' }),
  ncPark('somo', 'south-mountains-state-park', 'South Mountains State Park', 552861, 35.5963, -81.6, { hookups: 'electric' }),
  ncPark('stmo', 'stone-mountain-state-park', 'Stone Mountain State Park', 552862, 36.3873, -81.0273, { hookups: 'water-electric' }),
  ncPark('wium', 'william-b-umstead-state-park', 'William B. Umstead State Park', 552839, 35.8905, -78.7502),
]

export const STATE_PARKS: readonly Campground[] = [...SC_STATE_PARKS, ...NC_STATE_PARKS]
