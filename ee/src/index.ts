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

  const isCloud = ctx.env.SUBIZA_DEPLOYMENT_MODE === 'cloud'
  const features = isCloud ? ['custom_roles', 'sso', 'billing'] : ['custom_roles', 'sso']

  const appWithEe = ctx.app
    .get('/api/v1/ee/status', () => ({
      enabled: true,
      features
    }))
    .use(createEnterpriseRolesModule(ctx))
    .use(createEnterpriseSsoModule(ctx))

  if (isCloud) {
    appWithEe.use(createEnterpriseBillingModule(ctx))
  }
}
