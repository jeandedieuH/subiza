import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import type { RealtimePubSub } from '../../libs/pubsub'
import { HealthModel } from './model'
import { getLiveHealth, getReadyHealth } from './service'

export function createHealthModule({
  dbClients,
  pubsub,
  env
}: {
  dbClients: DbClients
  pubsub?: RealtimePubSub
  env?: Pick<AppEnv, 'PUBSUB_DRIVER'>
}) {
  return new Elysia({ name: 'module:health', prefix: '/health' })
    .get(
      '/live',
      {
        response: {
          200: HealthModel.liveResponse
        }
      },
      () => getLiveHealth()
    )
    .get(
      '/ready',
      {
        response: {
          200: HealthModel.readyResponse,
          503: HealthModel.readyResponse
        }
      },
      async ({ status }) => {
        const result = await getReadyHealth({
          dbClients,
          ...(pubsub ? { pubsub } : {}),
          ...(env ? { env } : {})
        })
        if (!result.ok) {
          return status(503, result.payload)
        }
        return result.payload
      }
    )
}
