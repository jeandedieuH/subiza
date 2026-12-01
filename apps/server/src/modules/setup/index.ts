import type { KeyRingConfig, SubizaAuth } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import { Elysia } from 'elysia'
import { SetupModel } from './model'
import { getSetupStatus, initializeSetup } from './service'

export interface CreateSetupModuleInput {
  dbClients: DbClients
  auth: SubizaAuth
  keyConfig: KeyRingConfig
}

export function createSetupModule({ dbClients, auth, keyConfig }: CreateSetupModuleInput) {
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
          409: SetupModel.errorResponse
        }
      },
      async ({ body, request, set, status }) => {
        const result = await initializeSetup({
          dbClients,
          auth,
          keyConfig,
          input: body,
          headers: request.headers
        })

        if (!result.ok) {
          return status(result.statusCode, { error: result.error })
        }

        if (result.setCookieHeader) {
          set.headers['set-cookie'] = result.setCookieHeader
        }

        return status(201, result.data)
      }
    )
}
