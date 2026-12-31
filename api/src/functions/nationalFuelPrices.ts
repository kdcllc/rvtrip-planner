// National average fuel prices from fueleconomy.gov, fetched server-side because the browser is blocked by CORS.
//   GET /api/fuel-prices/national
// The upstream URL is fixed, the upstream body is never echoed, and the last good result is kept
// in memory for one hour. A failed refresh returns 502; older results are never served.
import { app } from '@azure/functions'
import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions'
import { error, fromException, json } from '../shared/http'
import { validateSession } from '../shared/session'

const UPSTREAM_URL = 'https://www.fueleconomy.gov/ws/rest/fuelprices'
const UPSTREAM_TIMEOUT_MS = 8_000
const CACHE_TTL_MS = 3_600_000
const OPTIONAL_GRADES = ['midgrade', 'premium', 'diesel'] as const

export type NationalFuelPrices = {
  regular: number
  midgrade?: number
  premium?: number
  diesel?: number
  source: 'fueleconomy.gov'
  fetchedAt: string
}

type Deps = { fetch: typeof fetch; now: () => number }

const defaultDeps: Deps = { fetch: (input, init) => fetch(input, init), now: () => Date.now() }

let cached: { body: NationalFuelPrices; storedAt: number } | null = null

function readPrice(xml: string, tag: string): number | undefined {
  const match = new RegExp(`<${tag}>\\s*(\\d+(?:\\.\\d+)?)\\s*</${tag}>`).exec(xml)
  return match ? Number(match[1]) : undefined
}

function parsePrices(xml: string, fetchedAt: string): NationalFuelPrices | null {
  // A truncated or non-XML document (for example an HTML error page) lacks the complete root element.
  if (!/<fuelPrices[\s>][\s\S]*<\/fuelPrices>\s*$/.test(xml)) return null
  const regular = readPrice(xml, 'regular')
  if (regular === undefined) return null
  const body: NationalFuelPrices = { regular, source: 'fueleconomy.gov', fetchedAt }
  for (const grade of OPTIONAL_GRADES) {
    const price = readPrice(xml, grade)
    if (price !== undefined) body[grade] = price
  }
  return body
}

async function fetchPrices(deps: Deps): Promise<NationalFuelPrices | null> {
  try {
    const res = await deps.fetch(UPSTREAM_URL, {
      headers: { Accept: 'application/xml' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    })
    if (!res.ok) return null
    return parsePrices(await res.text(), new Date(deps.now()).toISOString())
  } catch {
    return null
  }
}

export async function getNationalFuelPrices(
  req: HttpRequest,
  _context?: InvocationContext,
  deps: Deps = defaultDeps,
): Promise<HttpResponseInit> {
  try {
    const user = await validateSession(req)
    if (!user) return error(401, 'Unauthorized')

    if (!cached || deps.now() - cached.storedAt >= CACHE_TTL_MS) {
      const body = await fetchPrices(deps)
      if (!body) return error(502, 'Fuel prices are unavailable', 'UPSTREAM_UNAVAILABLE')
      cached = { body, storedAt: deps.now() }
    }
    return { ...json(cached.body), headers: { 'Cache-Control': 'public, max-age=3600' } }
  } catch (err) {
    return fromException(err)
  }
}

app.http('getNationalFuelPrices', {
  route: 'fuel-prices/national',
  methods: ['GET'],
  authLevel: 'anonymous',
  handler: getNationalFuelPrices,
})
