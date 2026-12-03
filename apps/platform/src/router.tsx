import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect
} from '@tanstack/react-router'
import { InboxPage } from '@/components/inbox/inbox-page'
import { TeamsPanel } from '@/components/inbox/teams-panel'
import { KnowledgePanel } from '@/components/knowledge/knowledge-panel'
import { AppShell } from '@/components/layout/app-shell'
import { AiSettingsPanel } from '@/components/settings/ai-settings-panel'
import { EmailChannelsPanel } from '@/components/settings/email-channels-panel'
import { McpSettingsPanel } from '@/components/settings/mcp-settings-panel'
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
  const { workspaceId, teams } = useWorkspace()
  return <TeamsPanel workspaceId={workspaceId} teams={teams} />
}

const teamsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'teams',
  component: TeamsRouteComponent
})

function ChannelsRouteComponent() {
  const { workspaceId } = useWorkspace()
  return <EmailChannelsPanel workspaceId={workspaceId} />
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

const channelsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: 'channels',
  component: ChannelsRouteComponent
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
    channelsRoute,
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
