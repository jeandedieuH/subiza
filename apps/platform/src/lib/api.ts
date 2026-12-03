import { treaty } from '@elysia/eden'
import type { App } from '@subiza/server/app'
import type {
  AiAgentDto,
  AiUsageLedgerEntryDto,
  ApproveMcpToolInput,
  AttachmentDto,
  ContactDetailDto,
  ConversationSummaryDto,
  CopilotDraftOutput,
  CreateEmailConnectionInput,
  CreateKbSourceInput,
  CreateMcpServerInput,
  CreateMessageInput,
  CreateTeamInput,
  EmailConnectionSummaryDto,
  EmailPreviewInput,
  EmailPreviewResponseDto,
  EmbeddingConfig,
  InboxView,
  InboxViewCountsDto,
  InitializeSetupInput,
  KbArticleDetailDto,
  KbArticleSummaryDto,
  KbCollectionDto,
  KbReindexJobDto,
  KbSearchResultDto,
  KbSourceDto,
  McpApprovalDto,
  McpServerDto,
  PublicEmbeddingConfig,
  PublicWorkspaceAiConfig,
  SetupStatusResponse,
  TeamSummary,
  TimelineEventDto,
  UpdateConversationInput,
  UpdateMcpServerInput,
  UpdateWorkspaceInput,
  UpsertAiAgentInput,
  UpsertWorkspaceAiConfigInput,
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

const apiOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'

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

export async function fetchWorkspaceDetail(workspaceId: string) {
  const res = await server.workspaces({ workspaceId }).get()
  return unwrapEden(res)
}

export async function updateWorkspace(input: { workspaceId: string; data: UpdateWorkspaceInput }) {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).patch(input.data)
  return unwrapEden(res)
}

export async function fetchWorkspaceMembers(
  workspaceId: string
): Promise<{ members: WorkspaceMemberSummaryDto[] }> {
  const res = await server.workspaces({ workspaceId }).members.get()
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
): Promise<{ embedding: PublicEmbeddingConfig | null }> {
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
