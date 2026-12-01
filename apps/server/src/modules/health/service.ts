import { type DbClients, sql } from '@subiza/db'
import type { HealthLiveDto, HealthReadyDto } from './model'

export function getLiveHealth(): HealthLiveDto {
  return {
    status: 'ok',
    service: 'subiza-server',
    timestamp: new Date().toISOString()
  }
}

export async function getReadyHealth({
  dbClients
}: {
  dbClients: DbClients
}): Promise<{ ok: boolean; payload: HealthReadyDto }> {
  try {
    await dbClients.appDb.execute(sql`SELECT 1`)
    return {
      ok: true,
      payload: {
        status: 'ready',
        checks: { postgres: 'ok' },
        timestamp: new Date().toISOString()
      }
    }
  } catch {
    return {
      ok: false,
      payload: {
        status: 'degraded',
        checks: { postgres: 'error' },
        timestamp: new Date().toISOString()
      }
    }
  }
}
