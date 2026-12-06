import { type DbClients, sql } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import type { RealtimePubSub } from '../../libs/pubsub'
import type { HealthLiveDto, HealthReadyDto } from './model'

export function getLiveHealth(): HealthLiveDto {
  return {
    status: 'ok',
    service: 'subiza-server',
    timestamp: new Date().toISOString()
  }
}

export async function getReadyHealth({
  dbClients,
  pubsub,
  env
}: {
  dbClients: DbClients
  pubsub?: RealtimePubSub
  env?: Pick<AppEnv, 'PUBSUB_DRIVER'>
}): Promise<{ ok: boolean; payload: HealthReadyDto }> {
  let postgresStatus: 'ok' | 'error' = 'ok'
  try {
    await dbClients.appDb.execute(sql`SELECT 1`)
  } catch {
    postgresStatus = 'error'
  }

  let valkeyStatus: 'ok' | 'error' | 'skipped' | undefined
  if (env?.PUBSUB_DRIVER === 'valkey') {
    if (pubsub?.ping) {
      valkeyStatus = (await pubsub.ping().catch(() => false)) ? 'ok' : 'error'
    } else {
      valkeyStatus = 'error'
    }
  } else if (env) {
    valkeyStatus = 'skipped'
  }

  const ok = postgresStatus === 'ok' && valkeyStatus !== 'error'
  const checks: HealthReadyDto['checks'] = {
    postgres: postgresStatus,
    ...(valkeyStatus ? { valkey: valkeyStatus } : {})
  }

  return {
    ok,
    payload: {
      status: ok ? 'ready' : 'degraded',
      checks,
      timestamp: new Date().toISOString()
    }
  }
}
