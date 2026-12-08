import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect
} from '@tanstack/react-router'
import { CompaniesPage } from '@/components/crm/companies-page'
import { ContactsPage } from '@/components/crm/contacts-page'
import { InboxPage } from '@/components/inbox/inbox-page'
import { TeamsPanel } from '@/components/inbox/teams-panel'
import { KnowledgePanel } from '@/components/knowledge/knowledge-panel'
import { AppShell } from '@/components/layout/app-shell'
import { NotificationsPage } from '@/components/notifications/notifications-page'
import { AiSettingsPanel } from '@/components/settings/ai-settings-panel'
import { AnalyticsDashboard } from '@/components/settings/analytics-dashboard'
import { AuditLogPanel } from '@/components/settings/audit-log-panel'
import { BillingSettingsPage } from '@/components/settings/billing-settings-page'
import { ChannelsPage } from '@/components/settings/channels-page'
import { CustomAttributesPanel } from '@/components/settings/custom-attributes-panel'
import { DeveloperPanel } from '@/components/settings/developer-panel'
import { IntegrationsPanel } from '@/components/settings/integrations-panel'
import { McpSettingsPanel } from '@/components/settings/mcp-settings-panel'
import { PrivacyPanel } from '@/components/settings/privacy-panel'
import { ProactiveTriggersPanel } from '@/components/settings/proactive-triggers-panel'
import { RolesSettingsPage } from '@/components/settings/roles-settings-page'
import { SecuritySettingsPage } from '@/components/settings/security-settings-page'
import { SsoSettingsPage } from '@/components/settings/sso-settings-page'
import { WorkflowsPanel } from '@/components/settings/workflows-panel'
import { WorkspaceSettingsPage } from '@/components/settings/workspace/workspace-settings-page'
import { DEFAULT_INBOX_VIEW, isInboxView } from '@/lib/inbox-views'
import { useWorkspace } from '@/lib/workspace-context'

const rootRoute = createRootRoute({
  component: function RootRouteComponent() {
    return <Outlet />
  }
})

// The shell is pathless: it provides the workspace rail while child routes own the content area.
const appShellRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app-shell',
  component: AppShell
})

const indexRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({
      to: '/inbox/$view/{-$conversationId}',
      params: { view: DEFAULT_INBOX_VIEW, conversationId: undefined }
    })
  }
})

const inboxRedirectRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'inbox',
  beforeLoad: () => {
    throw redirect({
      to: '/inbox/$view/{-$conversationId}',
      params: { view: DEFAULT_INBOX_VIEW, conversationId: undefined }
    })
  }
})

const inboxRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'inbox/$view/{-$conversationId}',
  beforeLoad: ({ params }) => {
    if (!isInboxView(params.view)) {
      throw redirect({
        to: '/inbox/$view/{-$conversationId}',
        params: { view: DEFAULT_INBOX_VIEW, conversationId: params.conversationId }
      })
    }
  },
  component: function InboxRouteComponent() {
    const params = inboxRoute.useParams()
    if (!isInboxView(params.view)) return null
    return <InboxPage view={params.view} conversationId={params.conversationId} />
  }
})

function TeamsRouteComponent() {
  const { workspaceId, currentWorkspace, teams } = useWorkspace()
  return (
    <TeamsPanel
      workspaceId={workspaceId}
      currentRole={currentWorkspace?.role ?? null}
      teams={teams}
    />
  )
}

const teamsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'teams',
  component: TeamsRouteComponent
})

function ChannelsRouteComponent() {
  const { workspaceId } = useWorkspace()
  return <ChannelsPage workspaceId={workspaceId} />
}

function KnowledgeRouteComponent() {
  const { workspaceId, currentWorkspace } = useWorkspace()
  return <KnowledgePanel workspaceId={workspaceId} workspaceSlug={currentWorkspace?.slug ?? null} />
}

const knowledgeRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'knowledge',
  component: KnowledgeRouteComponent
})

function AiRouteComponent() {
  const { workspaceId } = useWorkspace()
  return <AiSettingsPanel workspaceId={workspaceId} />
}

function McpRouteComponent() {
  const { workspaceId } = useWorkspace()
  return <McpSettingsPanel workspaceId={workspaceId} />
}

const aiRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'ai',
  component: AiRouteComponent
})

const mcpRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'mcp',
  component: McpRouteComponent
})

function DeveloperRouteComponent() {
  const { workspaceId } = useWorkspace()
  return <DeveloperPanel key={workspaceId ?? 'none'} workspaceId={workspaceId ?? ''} />
}

function WorkflowsRouteComponent() {
  const { workspaceId } = useWorkspace()
  return <WorkflowsPanel workspaceId={workspaceId ?? ''} />
}

function IntegrationsRouteComponent() {
  const { workspaceId } = useWorkspace()
  return <IntegrationsPanel workspaceId={workspaceId ?? ''} />
}

const developerRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'developer',
  component: DeveloperRouteComponent
})

const workflowsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'workflows',
  component: WorkflowsRouteComponent
})

const integrationsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'integrations',
  component: IntegrationsRouteComponent
})

function AnalyticsRouteComponent() {
  const { workspaceId } = useWorkspace()
  return <AnalyticsDashboard workspaceId={workspaceId ?? ''} />
}

const analyticsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'analytics',
  component: AnalyticsRouteComponent
})

function ProactiveRouteComponent() {
  const { workspaceId } = useWorkspace()
  return <ProactiveTriggersPanel workspaceId={workspaceId ?? ''} />
}

const proactiveRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'proactive',
  component: ProactiveRouteComponent
})

function PrivacyRouteComponent() {
  const { workspaceId, currentWorkspace } = useWorkspace()
  return (
    <PrivacyPanel
      key={workspaceId ?? 'none'}
      workspaceId={workspaceId ?? ''}
      currentRole={currentWorkspace?.role ?? null}
    />
  )
}

const privacyRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'privacy',
  component: PrivacyRouteComponent
})

function SettingsRouteComponent() {
  return <WorkspaceSettingsPage />
}

const settingsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'settings',
  component: SettingsRouteComponent
})

const securitySettingsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'settings/security',
  component: SecuritySettingsPage
})

const notificationsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'notifications',
  component: NotificationsPage
})

function AuditLogRouteComponent() {
  const { workspaceId, currentWorkspace } = useWorkspace()
  return <AuditLogPanel workspaceId={workspaceId} currentRole={currentWorkspace?.role ?? null} />
}

const auditLogRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'audit-log',
  component: AuditLogRouteComponent
})

const channelsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'channels',
  component: ChannelsRouteComponent
})

function ContactsRouteComponent() {
  const { workspaceId, currentWorkspace } = useWorkspace()
  return <ContactsPage workspaceId={workspaceId} currentRole={currentWorkspace?.role ?? null} />
}

const contactsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'contacts',
  component: ContactsRouteComponent
})

function CompaniesRouteComponent() {
  const { workspaceId, currentWorkspace } = useWorkspace()
  return <CompaniesPage workspaceId={workspaceId} currentRole={currentWorkspace?.role ?? null} />
}

const companiesRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'companies',
  component: CompaniesRouteComponent
})

function ContactDetailRouteComponent() {
  const { workspaceId, currentWorkspace } = useWorkspace()
  const { contactId } = contactDetailRoute.useParams()
  return (
    <ContactsPage
      workspaceId={workspaceId}
      currentRole={currentWorkspace?.role ?? null}
      initialContactId={contactId}
    />
  )
}

const contactDetailRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'contacts/$contactId',
  component: ContactDetailRouteComponent
})

function CompanyDetailRouteComponent() {
  const { workspaceId, currentWorkspace } = useWorkspace()
  const { companyId } = companyDetailRoute.useParams()
  return (
    <CompaniesPage
      workspaceId={workspaceId}
      currentRole={currentWorkspace?.role ?? null}
      initialCompanyId={companyId}
    />
  )
}

const companyDetailRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'companies/$companyId',
  component: CompanyDetailRouteComponent
})

function CustomAttributesRouteComponent() {
  const { workspaceId, currentWorkspace } = useWorkspace()
  return (
    <CustomAttributesPanel workspaceId={workspaceId} currentRole={currentWorkspace?.role ?? null} />
  )
}

const customAttributesRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'settings/custom-attributes',
  component: CustomAttributesRouteComponent
})

const rolesSettingsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'settings/roles',
  component: RolesSettingsPage
})

const ssoSettingsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'settings/sso',
  component: SsoSettingsPage
})

const billingSettingsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'settings/billing',
  component: BillingSettingsPage
})

const catchAllRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '$',
  beforeLoad: () => {
    throw redirect({
      to: '/inbox/$view/{-$conversationId}',
      params: { view: DEFAULT_INBOX_VIEW, conversationId: undefined }
    })
  }
})

const routeTree = rootRoute.addChildren([
  appShellRoute.addChildren([
    indexRoute,
    inboxRedirectRoute,
    inboxRoute,
    teamsRoute,
    knowledgeRoute,
    aiRoute,
    mcpRoute,
    developerRoute,
    workflowsRoute,
    integrationsRoute,
    analyticsRoute,
    proactiveRoute,
    settingsRoute,
    securitySettingsRoute,
    notificationsRoute,
    privacyRoute,
    auditLogRoute,
    channelsRoute,
    contactsRoute,
    contactDetailRoute,
    companiesRoute,
    companyDetailRoute,
    customAttributesRoute,
    rolesSettingsRoute,
    ssoSettingsRoute,
    billingSettingsRoute,
    catchAllRoute
  ])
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
