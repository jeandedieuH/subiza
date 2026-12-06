import type { KeyRingConfig, SubizaAuth } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import type { AppLogger } from '../../libs/logger'
import { SetupModel } from './model'
import { getInstanceInfo, getSetupStatus, initializeSetup } from './service'

export interface CreateSetupModuleInput {
  dbClients: DbClients
  auth: SubizaAuth
  keyConfig: KeyRingConfig
  env: AppEnv
  logger: AppLogger
}

export function createSetupModule({
  dbClients,
  auth,
  keyConfig,
  env,
  logger
}: CreateSetupModuleInput) {
  return new Elysia({ name: 'module:setup', prefix: '/api/v1/setup' })
    .get(
      '/status',
      {
        response: {
          200: SetupModel.statusResponse
        }
      },
      () => getSetupStatus({ dbClients })
    )
    .post(
      '/initialize',
      {
        body: SetupModel.initializeBody,
        response: {
          201: SetupModel.initializeResponse,
          400: SetupModel.errorResponse,
          404: SetupModel.errorResponse,
          409: SetupModel.errorResponse,
          500: SetupModel.errorResponse
        }
      },
      async ({ body, request, set, status }) => {
        const result = await initializeSetup({
          dbClients,
          auth,
          keyConfig,
          env,
          logger,
          input: body,
          headers: request.headers
        })

        if (!result.ok) {
          return status(result.statusCode, { error: result.error })
        }

        if (result.setCookies.length > 0) {
          set.headers['set-cookie'] = result.setCookies
        }

        return status(201, result.data)
      }
    )
}

export function createInstanceModule({ dbClients, env }: { dbClients: DbClients; env: AppEnv }) {
  return new Elysia({ name: 'module:instance', prefix: '/api/v1/instance' }).get(
    '/',
    {
      response: {
        200: SetupModel.instanceResponse
      }
    },
    () => getInstanceInfo({ dbClients, env })
  )
}
