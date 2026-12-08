import { createEnterpriseBillingModule } from './billing'
import { createEnterpriseRolesModule } from './roles'
import { createEnterpriseSsoModule } from './sso'
import type { EnterprisePluginContext } from './types'

export async function registerEnterprisePlugins(
  ctx: EnterprisePluginContext,
  licenseKey: string
): Promise<void> {
  if (!licenseKey || !ctx.dbClients || !ctx.authPlugin || !ctx.env || !ctx.keyConfig) {
    ctx.logger.warn('Enterprise (/ee) plugins skipped: missing required server context')
    return
  }

  ctx.app
    .get('/api/v1/ee/status', () => ({
      enabled: true,
      features: ['custom_roles', 'sso', 'billing']
    }))
    .use(createEnterpriseRolesModule(ctx))
    .use(createEnterpriseSsoModule(ctx))
    .use(createEnterpriseBillingModule(ctx))
}
