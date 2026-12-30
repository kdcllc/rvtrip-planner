// GET /api/manage/status: database reachability, e-mail and fuel price configuration.
import { app } from '@azure/functions'
import type { HttpRequest, HttpResponseInit } from '@azure/functions'
import type { AdminSystemStatus } from '../contract/admin'
import { requireAdmin } from '../shared/admin'
import { createAdminRepository, pingDatabase } from '../shared/adminRepository'
import { getEiaApiKey, requireSetting } from '../shared/config'
import { DatabaseUnavailableError } from '../shared/db'
import { isStale } from '../shared/fuelPriceFreshness'
import { fromException, json } from '../shared/http'

function emailConfigured(): boolean {
  try {
    requireSetting('ACS_CONNECTION_STRING')
    requireSetting('ACS_SENDER_ADDRESS')
    return true
  } catch {
    return false
  }
}

export async function adminStatus(req: HttpRequest): Promise<HttpResponseInit> {
  try {
    const admin = await requireAdmin(req)
    if (!('id' in admin)) return admin
    const now = Date.now()
    let database: AdminSystemStatus['database'] = 'ok'
    let series: AdminSystemStatus['fuelPrices']['series'] = []
    try {
      await pingDatabase()
      const rows = await createAdminRepository().fuelSeriesFreshness()
      series = rows.map((s) => ({ ...s, stale: isStale(s.fetchedAt, now) }))
    } catch (err) {
      if (!(err instanceof DatabaseUnavailableError)) throw err
      database = 'unavailable'
    }
    return json<AdminSystemStatus>({
      serverTime: new Date(now).toISOString(),
      database,
      email: { configured: emailConfigured() },
      fuelPrices: { configured: getEiaApiKey() !== null, series },
    })
  } catch (err) {
    return fromException(err)
  }
}

app.http('adminStatus', { route: 'manage/status', methods: ['GET'], authLevel: 'anonymous', handler: adminStatus })
