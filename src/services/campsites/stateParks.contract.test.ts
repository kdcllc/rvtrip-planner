import { describe, expect, it } from 'vitest'
import { CampgroundSchema } from '@contract/campground'
import { STATE_PARKS } from '../../domain/campsite/stateParks'

describe('curated state parks contract', () => {
  it.each(STATE_PARKS.map((park) => [park.id, park] as const))('%s matches the contract', (_, park) => {
    expect(CampgroundSchema.parse(park)).toEqual(park)
  })
})
