/* biome-ignore-all lint/suspicious/noExplicitAny: Eden Treaty dynamic proxies require loose access for newly added M5 routes. */
import { treaty } from '@elysia/eden'
import { platformEnv } from '@subiza/env/platform'
import type { App } from '@subiza/server/app'
import type {
  AiAgentDto,
  AiUsageLedgerEntryDto,
  ApproveMcpToolInput,
  AttachmentDto,
  AuditLogEntryDto,
  ContactDetailDto,
  ConversationSummaryDto,
  CopilotDraftOutput,
  CreateEmailConnectionInput,
  CreateInvitationInput,
  CreateKbSourceInput,
  CreateMcpServerInput,
  CreateMessageInput,
  CreateTeamInput,
  CreateWorkspaceInput,
  EmailConnectionSummaryDto,
  EmailPreviewInput,
  EmailPreviewResponseDto,
  EmbeddingConfig,
  InboxView,
  InboxViewCountsDto,
  InitializeSetupInput,
  InstanceInfo,
  InvitableRole,
  InvitationPreview,
  InvitationSignupInput,
  InvitationSummary,
  KbArticleDetailDto,
  KbArticleSummaryDto,
  KbCollectionDto,
  KbReindexJobDto,
  KbSearchResultDto,
  KbSourceDto,
  ManagedAiStatusDto,
  McpApprovalDto,
  McpServerDto,
  PublicEmbeddingConfig,
  PublicWorkspaceAiConfig,
  SetupStatusResponse,
  SlugAvailabilityResponse,
  TeamSummary,
  TimelineEventDto,
  UpdateConversationInput,
  UpdateMcpServerInput,
  UpdateTeamInput,
  UpdateWorkspaceInput,
  UpdateWorkspaceMemberInput,
  UpsertAiAgentInput,
  UpsertWorkspaceAiConfigInput,
  WorkspaceCreationEligibility,
  WorkspaceDetail,
  WorkspaceMemberSummaryDto,
  WorkspaceSummary
} from '@subiza/shared'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// VITE_SERVER_URL (validated in @subiza/env/platform) overrides the API origin;
// otherwise fall back to same-origin, which the Vite dev proxy forwards to the server.
export const apiOrigin =
  platformEnv.VITE_SERVER_URL ??
  (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3001')

export function buildApiUrl(path: string): string {
  return new URL(path, apiOrigin).toString()
}

/**
 * End-to-end typed Eden Treaty client inferred directly from @subiza/server's App type.
 * parseDate is disabled so ISO string timestamps remain consistent with shared DTO schemas.
 */
export const eden = treaty<App>(apiOrigin, {
  fetch: {
    credentials: 'include'
  },
  parseDate: false
})

interface EdenResult<T> {
  data: T | null
  error: {
    status: number
    value: unknown
  } | null
  status: number
}

const server = eden.api.v1

function extractErrorMessage(value: unknown, status: number): string {
  if (typeof value === 'string' && value.length > 0) return value
  if (value && typeof value === 'object') {
    const record = value as { error?: unknown; message?: unknown }
    if (typeof record.error === 'string' && record.error.length > 0) return record.error
    if (typeof record.message === 'string' && record.message.length > 0) return record.message
  }
  return `Request failed (${status})`
}

function unwrapEden<T>(result: EdenResult<T>): T {
  if (result.error) {
    throw new ApiError(result.status, extractErrorMessage(result.error.value, result.status))
  }
  if (result.data === null) {
    throw new ApiError(result.status, `Empty response (${result.status})`)
  }
  return result.data
}

export async function fetchInstanceInfo(): Promise<InstanceInfo> {
  const res = await server.instance.get()
  return unwrapEden(res)
}

export async function fetchSetupStatus(): Promise<SetupStatusResponse> {
  const res = await server.setup.status.get()
  return unwrapEden(res)
}

export async function initializeInstance(
  input: InitializeSetupInput
): Promise<{ workspace: { id: string; slug: string; name: string } }> {
  const res = await server.setup.initialize.post(input)
  return unwrapEden(res)
}

export async function fetchWorkspaces(): Promise<{ workspaces: WorkspaceSummary[] }> {
  const res = await server.workspaces.get()
  return unwrapEden(res)
}

export async function checkWorkspaceSlugAvailability(
  slug: string
): Promise<SlugAvailabilityResponse> {
  const res = await server.workspaces['slug-availability'].get({ query: { slug } })
  return unwrapEden(res)
}

export async function fetchWorkspaceCreationEligibility(): Promise<WorkspaceCreationEligibility> {
  const res = await server.workspaces['creation-eligibility'].get()
  return unwrapEden(res)
}

export async function createWorkspace(
  input: CreateWorkspaceInput
): Promise<{ workspace: WorkspaceSummary }> {
  const res = await server.workspaces.post(input)
  return unwrapEden(res)
}

export async function fetchWorkspaceInvitations(
  workspaceId: string
): Promise<{ invitations: InvitationSummary[] }> {
  const res = await server.workspaces({ workspaceId }).invitations.get()
  return unwrapEden(res)
}

export async function createWorkspaceInvitation(input: {
  workspaceId: string
  data: CreateInvitationInput
}): Promise<{ invitation: InvitationSummary }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .invitations.post(input.data)
  return unwrapEden(res)
}

export async function revokeWorkspaceInvitation(input: {
  workspaceId: string
  invitationId: string
}): Promise<{ ok: true }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .invitations({ invitationId: input.invitationId })
    .delete()
  return unwrapEden(res)
}

export async function resendWorkspaceInvitation(input: {
  workspaceId: string
  invitationId: string
}): Promise<{ invitation: InvitationSummary }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .invitations({ invitationId: input.invitationId })
    .resend.post()
  return unwrapEden(res)
}

export async function fetchInvitationPreview(token: string): Promise<InvitationPreview> {
  const res = await server.invitations({ token }).get()
  return unwrapEden(res)
}

export async function acceptInvitation(token: string): Promise<{
  workspace: { id: string; slug: string; name: string }
  role: InvitableRole
}> {
  const res = await server.invitations({ token }).accept.post()
  return unwrapEden(res)
}

export async function signupWithInvitation(input: {
  token: string
  data: InvitationSignupInput
}): Promise<{
  workspace: { id: string; slug: string; name: string }
  role: InvitableRole
  user: { id: string; email: string; name: string }
}> {
  const res = await server.invitations({ token: input.token }).signup.post(input.data)
  return unwrapEden(res)
}

export async function fetchTeams(workspaceId: string): Promise<{ teams: TeamSummary[] }> {
  const res = await server.workspaces({ workspaceId }).teams.get()
  return unwrapEden(res)
}

export async function createTeam(input: {
  workspaceId: string
  data: CreateTeamInput
}): Promise<{ team: TeamSummary }> {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).teams.post(input.data)
  return unwrapEden(res)
}

export async function updateTeam(input: {
  workspaceId: string
  teamId: string
  data: UpdateTeamInput
}): Promise<{ team: TeamSummary }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .teams({ teamId: input.teamId })
    .patch(input.data)
  return unwrapEden(res)
}

export async function deleteTeam(input: {
  workspaceId: string
  teamId: string
}): Promise<{ ok: true }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .teams({ teamId: input.teamId })
    .delete()
  return unwrapEden(res)
}

export async function addTeamMember(input: {
  workspaceId: string
  teamId: string
  userId: string
}): Promise<{ team: TeamSummary }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .teams({ teamId: input.teamId })
    .members.post({ userId: input.userId })
  return unwrapEden(res)
}

export async function removeTeamMember(input: {
  workspaceId: string
  teamId: string
  memberUserId: string
}): Promise<{ team: TeamSummary }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .teams({ teamId: input.teamId })
    .members({ memberUserId: input.memberUserId })
    .delete()
  return unwrapEden(res)
}

export async function fetchWorkspaceDetail(
  workspaceId: string
): Promise<{ workspace: WorkspaceDetail }> {
  const res = await server.workspaces({ workspaceId }).get()
  return unwrapEden(res)
}

export async function updateWorkspace(input: {
  workspaceId: string
  data: UpdateWorkspaceInput
}): Promise<{ workspace: WorkspaceDetail }> {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).patch(input.data)
  return unwrapEden(res)
}

export async function deleteWorkspace(workspaceId: string): Promise<{ ok: true }> {
  const res = await server.workspaces({ workspaceId }).delete()
  return unwrapEden(res)
}

export async function fetchWorkspaceHmacSecret(workspaceId: string): Promise<{ secret: string }> {
  const res = await server.workspaces({ workspaceId })['hmac-secret'].get()
  return unwrapEden(res)
}

export async function rotateWorkspaceHmacSecret(workspaceId: string): Promise<{ secret: string }> {
  const res = await server.workspaces({ workspaceId })['hmac-secret'].rotate.post()
  return unwrapEden(res)
}

export async function fetchWorkspaceMembers(
  workspaceId: string
): Promise<{ members: WorkspaceMemberSummaryDto[] }> {
  const res = await server.workspaces({ workspaceId }).members.get()
  return unwrapEden(res)
}

export async function updateWorkspaceMember(input: {
  workspaceId: string
  memberUserId: string
  data: UpdateWorkspaceMemberInput
}): Promise<{ member: WorkspaceMemberSummaryDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .members({ memberUserId: input.memberUserId })
    .patch(input.data)
  return unwrapEden(res)
}

export async function removeWorkspaceMember(input: {
  workspaceId: string
  memberUserId: string
}): Promise<{ ok: true }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .members({ memberUserId: input.memberUserId })
    .delete()
  return unwrapEden(res)
}

export async function fetchWorkspaceAuditLogs(input: {
  workspaceId: string
  limit?: number | undefined
  actionPrefix?: string | undefined
}): Promise<{ entries: AuditLogEntryDto[] }> {
  const res = await server.workspaces({ workspaceId: input.workspaceId })['audit-logs'].get({
    query: {
      limit: input.limit ?? 50,
      ...(input.actionPrefix ? { actionPrefix: input.actionPrefix } : {})
    }
  })
  return unwrapEden(res)
}

export interface ConversationListResponse {
  conversations: ConversationSummaryDto[]
  counts: InboxViewCountsDto
  lastSeq: number
}

export async function fetchConversations(input: {
  workspaceId: string
  view: InboxView
  search?: string | undefined
}): Promise<ConversationListResponse> {
  const trimmedSearch = input.search?.trim()
  const res = await server.workspaces({ workspaceId: input.workspaceId }).conversations.get({
    query: {
      view: input.view,
      limit: 50,
      ...(trimmedSearch ? { search: trimmedSearch } : {})
    }
  })
  return unwrapEden(res)
}

export interface ConversationDetailResponse {
  conversation: ConversationSummaryDto
  contact: ContactDetailDto
  events: TimelineEventDto[]
  lastSeq: number
}

export async function fetchConversationDetail(input: {
  workspaceId: string
  conversationId: string
}): Promise<ConversationDetailResponse> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .conversations({ conversationId: input.conversationId })
    .get()
  return unwrapEden(res)
}

export async function sendConversationMessage(input: {
  workspaceId: string
  conversationId: string
  data: CreateMessageInput
}): Promise<{ event: TimelineEventDto; conversation: ConversationSummaryDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .conversations({ conversationId: input.conversationId })
    .messages.post(input.data)
  return unwrapEden(res)
}

export async function updateConversation(input: {
  workspaceId: string
  conversationId: string
  data: UpdateConversationInput
}): Promise<{ conversation: ConversationSummaryDto; events: TimelineEventDto[] }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .conversations({ conversationId: input.conversationId })
    .patch(input.data)
  return unwrapEden(res)
}

export async function uploadAttachment(input: {
  workspaceId: string
  file: File
}): Promise<{ attachment: AttachmentDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .attachments.post({ file: input.file })
  return unwrapEden(res)
}

export async function fetchEmailConnections(
  workspaceId: string
): Promise<{ connections: EmailConnectionSummaryDto[] }> {
  const res = await server.workspaces({ workspaceId }).channels.email.get()
  return unwrapEden(res)
}

export async function createEmailConnection(input: {
  workspaceId: string
  data: CreateEmailConnectionInput
}): Promise<{ connection: EmailConnectionSummaryDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .channels.email.post(input.data)
  return unwrapEden(res)
}

export async function deleteEmailConnection(input: {
  workspaceId: string
  connectionId: string
}): Promise<{ deleted: boolean }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .channels.email({ connectionId: input.connectionId })
    .delete()
  return unwrapEden(res)
}

export async function previewEmailReply(input: {
  workspaceId: string
  data: EmailPreviewInput
}): Promise<EmailPreviewResponseDto> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .channels.email.preview.post(input.data)
  return unwrapEden(res)
}

export async function fetchKbCollections(
  workspaceId: string
): Promise<{ collections: KbCollectionDto[] }> {
  const res = await server.workspaces({ workspaceId }).kb.collections.get()
  return unwrapEden(res)
}

export async function createKbCollection(input: {
  workspaceId: string
  title: string
  visibility: 'public' | 'private'
}) {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).kb.collections.post(input)
  return unwrapEden(res)
}

export async function fetchKbArticles(
  workspaceId: string
): Promise<{ articles: KbArticleSummaryDto[] }> {
  const res = await server.workspaces({ workspaceId }).kb.articles.get()
  return unwrapEden(res)
}

export async function createKbArticle(input: {
  workspaceId: string
  collectionId: string
  title: string
  contentMarkdown: string
  status: 'draft' | 'published'
}): Promise<{ article: KbArticleDetailDto }> {
  const { workspaceId, ...data } = input
  const res = await server.workspaces({ workspaceId }).kb.articles.post(data)
  return unwrapEden(res)
}

export async function searchKb(input: {
  workspaceId: string
  query: string
}): Promise<{ results: KbSearchResultDto[] }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .kb.search.post({ query: input.query, limit: 8, includePrivate: true })
  return unwrapEden(res)
}

export async function fetchKbSources(workspaceId: string): Promise<{ sources: KbSourceDto[] }> {
  const res = await server.workspaces({ workspaceId }).kb.sources.get()
  return unwrapEden(res)
}

export async function createKbSource(input: {
  workspaceId: string
  data: CreateKbSourceInput
}): Promise<{ source: KbSourceDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .kb.sources.post(input.data)
  return unwrapEden(res)
}

export async function syncKbSource(input: {
  workspaceId: string
  sourceId: string
}): Promise<{ ok: boolean }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .kb.sources({ sourceId: input.sourceId })
    .sync.post()
  return unwrapEden(res)
}

export async function uploadKbDocument(input: {
  workspaceId: string
  file: File
  collectionId?: string
}): Promise<{ article: KbArticleDetailDto }> {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).kb.documents.post({
    file: input.file,
    ...(input.collectionId ? { collectionId: input.collectionId } : {})
  })
  return unwrapEden(res)
}

export async function fetchKbEmbedding(
  workspaceId: string
): Promise<{ embedding: PublicEmbeddingConfig | null; managed?: boolean | undefined }> {
  const res = await server.workspaces({ workspaceId }).kb.embedding.get()
  return unwrapEden(res)
}

export async function saveKbEmbedding(input: {
  workspaceId: string
  data: EmbeddingConfig
}): Promise<{ job: KbReindexJobDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .kb.embedding.put(input.data)
  return unwrapEden(res)
}

export async function fetchKbReindexJobs(
  workspaceId: string
): Promise<{ jobs: KbReindexJobDto[] }> {
  const res = await server.workspaces({ workspaceId }).kb['reindex-jobs'].get()
  return unwrapEden(res)
}

export async function fetchAiConfig(workspaceId: string): Promise<{
  config: PublicWorkspaceAiConfig
  agent: AiAgentDto | null
  managed?: ManagedAiStatusDto | undefined
}> {
  const res = await server.workspaces({ workspaceId }).ai.config.get()
  return unwrapEden(res)
}

export async function saveAiProviderConfig(input: {
  workspaceId: string
  data: UpsertWorkspaceAiConfigInput
}): Promise<{ config: PublicWorkspaceAiConfig }> {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).ai.config.put(input.data)
  return unwrapEden(res)
}

export async function saveAiAgent(input: {
  workspaceId: string
  data: UpsertAiAgentInput
}): Promise<{ agent: AiAgentDto }> {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).ai.agent.put(input.data)
  return unwrapEden(res)
}

export async function fetchAiUsage(input: {
  workspaceId: string
  conversationId?: string
}): Promise<{ entries: AiUsageLedgerEntryDto[] }> {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).ai.usage.get({
    query: {
      limit: 100,
      ...(input.conversationId ? { conversationId: input.conversationId } : {})
    }
  })
  return unwrapEden(res)
}

export async function createCopilotDraft(input: {
  workspaceId: string
  conversationId: string
  instructions?: string
}): Promise<{ draft: CopilotDraftOutput }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .ai.conversations({ conversationId: input.conversationId })
    .copilot.post({
      includeCitations: true,
      ...(input.instructions ? { instructions: input.instructions } : {})
    })
  return unwrapEden(res)
}

export async function fetchMcpServers(workspaceId: string): Promise<{ servers: McpServerDto[] }> {
  const res = await server.workspaces({ workspaceId }).mcp.servers.get()
  return unwrapEden(res) as never
}

export async function createMcpServer(input: {
  workspaceId: string
  data: CreateMcpServerInput
}): Promise<{ server: McpServerDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .mcp.servers.post(input.data)
  return unwrapEden(res) as never
}

export async function updateMcpServer(input: {
  workspaceId: string
  serverId: string
  data: UpdateMcpServerInput
}): Promise<{ server: McpServerDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .mcp.servers({ serverId: input.serverId })
    .patch(input.data)
  return unwrapEden(res) as never
}

export async function syncMcpServer(input: {
  workspaceId: string
  serverId: string
}): Promise<{ server: McpServerDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .mcp.servers({ serverId: input.serverId })
    .sync.post()
  return unwrapEden(res) as never
}

export async function fetchMcpApprovals(input: {
  workspaceId: string
  conversationId?: string
}): Promise<{ approvals: McpApprovalDto[] }> {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).mcp.approvals.get({
    query: input.conversationId ? { conversationId: input.conversationId } : {}
  })
  return unwrapEden(res)
}

export async function approveMcpApproval(input: {
  workspaceId: string
  approvalId: string
  data?: ApproveMcpToolInput
}): Promise<{ approval: McpApprovalDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .mcp.approvals({ approvalId: input.approvalId })
    .approve.post(input.data ?? {})
  return unwrapEden(res)
}

export async function rejectMcpApproval(input: {
  workspaceId: string
  approvalId: string
  reason?: string
}): Promise<{ approval: McpApprovalDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .mcp.approvals({ approvalId: input.approvalId })
    .reject.post(input.reason ? { reason: input.reason } : {})
  return unwrapEden(res)
}

function unwrapAny<T = any>(res: unknown): T {
  return unwrapEden(res as never) as T
}

const automationApi = server as never as Record<string, any>

export async function fetchDeveloperData(workspaceId: string) {
  const ws = automationApi.workspaces({ workspaceId })
  const [apiKeys, webhooks, deliveries, liveCards] = await Promise.all([
    ws.developer['api-keys'].get(),
    ws.developer.webhooks.get(),
    ws.developer['webhook-deliveries'].get({ query: {} }),
    ws['live-cards'].get()
  ])
  return {
    apiKeys: unwrapAny(apiKeys).apiKeys,
    webhooks: unwrapAny(webhooks).webhooks,
    deliveries: unwrapAny(deliveries).deliveries,
    liveCards: unwrapAny(liveCards).endpoints
  }
}

export async function createApiKey(workspaceId: string, input: { name: string; scopes: string[] }) {
  return unwrapAny(
    await automationApi
      .workspaces({ workspaceId })
      .developer['api-keys'].post({ ...input, expiresAt: null })
  )
}

export async function revokeApiKey(workspaceId: string, apiKeyId: string) {
  return unwrapAny(
    await automationApi
      .workspaces({ workspaceId })
      .developer['api-keys']({ apiKeyId })
      .revoke.post()
  )
}

export async function createWebhook(workspaceId: string, input: { url: string; events: string[] }) {
  return unwrapAny(
    await automationApi
      .workspaces({ workspaceId })
      .developer.webhooks.post({ ...input, enabled: true })
  )
}

export async function updateWebhook(
  workspaceId: string,
  webhookId: string,
  input: { url: string; events: string[]; enabled: boolean }
) {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).developer.webhooks({ webhookId }).patch(input)
  )
}

export async function deleteWebhook(workspaceId: string, webhookId: string) {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).developer.webhooks({ webhookId }).delete()
  )
}

export async function replayWebhookDelivery(workspaceId: string, deliveryId: string) {
  return unwrapAny(
    await automationApi
      .workspaces({ workspaceId })
      .developer['webhook-deliveries']({ deliveryId })
      .replay.post()
  )
}

export async function createLiveCardEndpoint(
  workspaceId: string,
  input: { name: string; webhookUrl: string }
) {
  return unwrapAny(
    await automationApi
      .workspaces({ workspaceId })
      ['live-cards'].post({ ...input, cacheTtlSeconds: 60, timeoutMs: 3000, enabled: true })
  )
}

export async function updateLiveCardEndpoint(
  workspaceId: string,
  liveCardId: string,
  input: {
    name: string
    webhookUrl: string
    cacheTtlSeconds: number
    timeoutMs: number
    enabled: boolean
  }
) {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId })['live-cards']({ liveCardId }).patch(input)
  )
}

export async function fetchLiveCards(workspaceId: string, conversationId: string) {
  return unwrapAny(
    await automationApi
      .workspaces({ workspaceId })
      .conversations({ conversationId })
      ['live-cards'].get()
  )
}

export async function performLiveCardAction(
  workspaceId: string,
  endpointId: string,
  conversationId: string,
  action: string,
  payload: Record<string, unknown>
) {
  return unwrapAny(
    await automationApi
      .workspaces({ workspaceId })
      ['live-cards']({ liveCardId: endpointId })
      .conversations({ conversationId })
      .actions.post({ action, payload })
  )
}

export async function fetchAutomationData(workspaceId: string) {
  const ws = automationApi.workspaces({ workspaceId })
  const [workflows, runs, macros, sla] = await Promise.all([
    ws.workflows.get(),
    ws['workflow-runs'].get(),
    ws.macros.get(),
    ws['sla-policies'].get()
  ])
  return {
    workflows: unwrapAny(workflows).workflows,
    runs: unwrapAny(runs).runs,
    macros: unwrapAny(macros).macros,
    slaPolicies: unwrapAny(sla).policies
  }
}

export async function validateWorkflow(workspaceId: string, yamlSource: string) {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).workflows.validate.post({ yamlSource })
  )
}

export async function saveWorkflow(workspaceId: string, yamlSource: string) {
  return unwrapAny(await automationApi.workspaces({ workspaceId }).workflows.post({ yamlSource }))
}

export async function updateWorkflow(workspaceId: string, workflowId: string, yamlSource: string) {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).workflows({ workflowId }).patch({ yamlSource })
  )
}

export async function createMacro(
  workspaceId: string,
  input: { title: string; shortcut: string | null; bodyMarkdown: string }
) {
  return unwrapAny(
    await automationApi
      .workspaces({ workspaceId })
      .macros.post({ ...input, actions: [], visibility: 'workspace' })
  )
}

export async function fetchIntegrations(workspaceId: string) {
  const ws = automationApi.workspaces({ workspaceId })
  const [connections, links] = await Promise.all([
    ws.integrations.get(),
    ws.integrations.links.get()
  ])
  return { connections: unwrapAny(connections).connections, links: unwrapAny(links).links }
}

export async function createIntegration(
  workspaceId: string,
  input: { provider: string; name: string; config: Record<string, string> }
) {
  return unwrapAny(await automationApi.workspaces({ workspaceId }).integrations.post(input))
}

export async function createIssue(
  workspaceId: string,
  input: { provider: 'github' | 'linear'; conversationId: string; title: string; body: string }
) {
  return unwrapAny(await automationApi.workspaces({ workspaceId }).integrations.issues.post(input))
}
