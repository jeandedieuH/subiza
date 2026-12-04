import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router'
import { AiStudioPage } from '@/components/ai/ai-studio-page'
import { AnalyticsPage } from '@/components/analytics/analytics-page'
import { AuditLogsPage } from '@/components/audit/audit-logs-page'
import { AdminShell } from '@/components/layout/admin-shell'
import { OverviewPage } from '@/components/overview/overview-page'
import { PlatformSettingsPage } from '@/components/settings/platform-settings-page'
import { SystemOpsPage } from '@/components/system/system-ops-page'
import { UsersPage } from '@/components/users/users-page'
import { WorkspaceDetailPage } from '@/components/workspaces/workspace-detail-page'
import { WorkspacesPage } from '@/components/workspaces/workspaces-page'

const rootRoute = createRootRoute({
  component: AdminShell
})

const overviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: OverviewPage
})

const aiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ai',
  component: AiStudioPage
})

const workspacesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/workspaces',
  component: WorkspacesPage
})

const workspaceDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/workspaces/$workspaceId',
  component: WorkspaceDetailPage
})

const usersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/users',
  component: UsersPage
})

const analyticsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/analytics',
  component: AnalyticsPage
})

const systemRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/system',
  component: SystemOpsPage
})

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: PlatformSettingsPage
})

const auditLogsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/audit-logs',
  component: AuditLogsPage
})

const routeTree = rootRoute.addChildren([
  overviewRoute,
  aiRoute,
  workspacesRoute,
  workspaceDetailRoute,
  usersRoute,
  analyticsRoute,
  systemRoute,
  settingsRoute,
  auditLogsRoute
])

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent'
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
