import type { DbClients } from '@subiza/db'
import { Elysia } from 'elysia'
import { HealthModel } from './model'
import { getLiveHealth, getReadyHealth } from './service'

export function createHealthModule({ dbClients }: { dbClients: DbClients }) {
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
        const result = await getReadyHealth({ dbClients })
        if (!result.ok) {
          return status(503, result.payload)
        }
        return result.payload
      }
    )
}
