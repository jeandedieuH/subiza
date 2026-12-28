/* biome-ignore-all lint/suspicious/noExplicitAny: Eden Treaty dynamic proxies require loose access for newly added M5 routes. */
import { treaty } from '@elysia/eden'
import { msg } from '@lingui/core/macro'
import { platformEnv } from '@subiza/env/platform'
import type { App } from '@subiza/server/app'
import type {
  AgentNotificationDto,
  AiAgentChannelBindingInput,
  AiAgentDto,
  AiEditorAction,
  AiKbSuggestionDto,
  AiMonitorDto,
  AiMonitorMatchDto,
  AiMonitorTrendBucketDto,
  AiTriageOutput,
  AiUsageLedgerEntryDto,
  ApproveAiKbSuggestionInput,
  ApproveMcpToolInput,
  AssignmentPolicyDto,
  AttachmentDto,
  AuditLogEntryDto,
  BlockContactInput,
  BulkUpdateConversationsInput,
  CompanyDto,
  ContactDetailDto,
  ContactNoteDto,
  ContactSummaryDto,
  ConversationSummaryDto,
  CopilotDraftOutput,
  CopilotMessageDto,
  CopilotThreadDto,
  CreateContactNoteInput,
  CreateEmailConnectionInput,
  CreateInvitationInput,
  CreateKbArticleInput,
  CreateKbSourceInput,
  CreateMcpServerInput,
  CreateMessageInput,
  CreateTeamInput,
  CreateWorkspaceInput,
  CustomAttributeDefinitionDto,
  EmailConnectionSummaryDto,
  EmailPreviewInput,
  EmailPreviewResponseDto,
  EmbeddingConfig,
  InboxUnreadCountsDto,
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
  KbMediaAssetDto,
  KbPortalDto,
  KbReindexJobDto,
  KbSearchResultDto,
  KbSourceDto,
  MacroDto,
  ManagedAiStatusDto,
  McpApprovalDto,
  McpServerDto,
  MergeContactsInputDto,
  NotificationPreferencesDto,
  ProactiveTriggerDto,
  PublicEmbeddingConfig,
  PublicWorkspaceAiConfig,
  PushSubscriptionDto,
  RegisterPushSubscriptionInput,
  SavedSegmentDto,
  SavedViewDto,
  SavedViewFilters,
  SendTranscriptInput,
  SetupStatusResponse,
  SimulateWorkflowResultDto,
  SlaPolicyDto,
  SlugAvailabilityResponse,
  TeamSummary,
  TimelineEventDto,
  UpdateConversationInput,
  UpdateKbArticleInput,
  UpdateMcpServerInput,
  UpdateNotificationPreferencesInput,
  UpdateTeamInput,
  UpdateWorkspaceInput,
  UpdateWorkspaceMemberInput,
  UpsertAiAgentInput,
  UpsertAiMonitorInput,
  UpsertAssignmentPolicyInput,
  UpsertCompanyInput,
  UpsertContactInput,
  UpsertCustomAttributeInput,
  UpsertProactiveTriggerInput,
  UpsertSavedSegmentInput,
  UpsertSavedViewInput,
  UpsertSlaPolicyInput,
  UpsertWorkspaceAiConfigInput,
  UpsertWorkspaceLabelInput,
  WorkflowAction,
  WorkflowDefinition,
  WorkflowRecordDto,
  WorkflowRunDto,
  WorkspaceCreationEligibility,
  WorkspaceDetail,
  WorkspaceLabelDto,
  WorkspaceMemberSummaryDto,
  WorkspaceSummary
} from '@subiza/shared'
import { i18n } from '@/i18n'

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
  return i18n._(msg`Request failed (${status})`)
}

function unwrapEden<T>(result: EdenResult<T>): T {
  if (result.error) {
    throw new ApiError(result.status, extractErrorMessage(result.error.value, result.status))
  }
  if (result.data === null) {
    throw new ApiError(result.status, i18n._(msg`Empty response (${result.status})`))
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
  return unwrapEden(res) as { workspace: WorkspaceDetail }
}

export async function updateWorkspace(input: {
  workspaceId: string
  data: UpdateWorkspaceInput
}): Promise<{ workspace: WorkspaceDetail }> {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).patch(input.data)
  return unwrapEden(res) as { workspace: WorkspaceDetail }
}

// Logo upload uses multipart FormData; Eden treaty types plain objects, so use fetch directly.
export async function uploadWorkspaceLogo(input: {
  workspaceId: string
  file: File
}): Promise<{ workspace: WorkspaceDetail }> {
  const form = new FormData()
  form.append('file', input.file)
  const res = await fetch(
    buildApiUrl(`/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/logo`),
    {
      method: 'POST',
      credentials: 'include',
      body: form
    }
  )
  const payload = (await res.json().catch(() => null)) as {
    workspace?: WorkspaceDetail
    error?: string
  } | null
  if (!res.ok || !payload?.workspace) {
    throw new ApiError(
      res.status,
      payload?.error || i18n._(msg`Icon upload failed (${res.status})`)
    )
  }
  return { workspace: payload.workspace }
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
  filters?: SavedViewFilters | undefined
  sortBy?: 'last_event_at' | 'created_at' | 'priority' | undefined
  sortDir?: 'asc' | 'desc' | undefined
}): Promise<ConversationListResponse> {
  const trimmedSearch = input.search?.trim() || input.filters?.search?.trim()
  const res = await server.workspaces({ workspaceId: input.workspaceId }).conversations.get({
    query: {
      view: input.view,
      limit: 50,
      ...(trimmedSearch ? { search: trimmedSearch } : {}),
      ...(input.filters?.channel ? { channel: input.filters.channel } : {}),
      ...(input.filters?.status ? { status: input.filters.status } : {}),
      ...(input.filters?.priority ? { priority: input.filters.priority } : {}),
      ...(input.filters?.assigneeId ? { assigneeId: input.filters.assigneeId } : {}),
      ...(input.filters?.teamId ? { teamId: input.filters.teamId } : {}),
      ...(input.filters?.label ? { label: input.filters.label } : {}),
      ...(input.sortBy ? { sortBy: input.sortBy } : {}),
      ...(input.sortDir ? { sortDir: input.sortDir } : {})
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

export function emailOAuthStartUrl(workspaceId: string, provider: 'gmail' | 'microsoft') {
  return buildApiUrl(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/channels/email/oauth/${provider}/start`
  )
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

export async function fetchKbPortals(workspaceId: string): Promise<{ portals: KbPortalDto[] }> {
  const res = await server.workspaces({ workspaceId }).kb.portals.get()
  return unwrapEden(res) as { portals: KbPortalDto[] }
}

export async function createKbPortal(input: {
  workspaceId: string
  name: string
  customDomain?: string | null
  defaultLocale: string
}): Promise<{ portal: KbPortalDto }> {
  const { workspaceId, ...data } = input
  const res = await server.workspaces({ workspaceId }).kb.portals.post({
    supportedLocales: [data.defaultLocale],
    draftLocales: [],
    noindex: false,
    ...data
  })
  return unwrapEden(res) as { portal: KbPortalDto }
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

export async function fetchKbArticle(input: {
  workspaceId: string
  articleId: string
}): Promise<{ article: KbArticleDetailDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .kb.articles({ articleId: input.articleId })
    .get()
  return unwrapEden(res)
}

export async function updateKbArticle(
  input: UpdateKbArticleInput & {
    workspaceId: string
    articleId: string
  }
): Promise<{ article: KbArticleDetailDto }> {
  const { workspaceId, articleId, ...data } = input
  const res = await server.workspaces({ workspaceId }).kb.articles({ articleId }).patch(data)
  return unwrapEden(res)
}

export async function bulkKbArticles(input: {
  workspaceId: string
  articleIds: string[]
  action: 'publish' | 'archive' | 'delete'
}): Promise<{ affected: number }> {
  const { workspaceId, ...data } = input
  const res = await server.workspaces({ workspaceId }).kb.articles.bulk.post(data)
  return unwrapEden(res)
}

/** Uploads editor media with XHR specifically so large MP4 uploads expose progress and retry state. */
export function uploadKbMedia(input: {
  workspaceId: string
  file: File
  portalId?: string
  altText?: string
  onProgress?: (percent: number) => void
}): Promise<{ media: KbMediaAssetDto }> {
  return new Promise((resolve, reject) => {
    const form = new FormData()
    form.set('file', input.file)
    if (input.portalId) form.set('portalId', input.portalId)
    if (input.altText) form.set('altText', input.altText)

    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/kb/media`)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) input.onProgress?.(Math.round((event.loaded / event.total) * 100))
    }
    xhr.onload = () => {
      try {
        const body = JSON.parse(xhr.responseText || '{}') as {
          media?: KbMediaAssetDto
          error?: string
        }
        if (xhr.status >= 200 && xhr.status < 300 && body.media) resolve({ media: body.media })
        else reject(new Error(body.error || i18n._(msg`Upload failed with status ${xhr.status}`)))
      } catch {
        reject(new Error(i18n._(msg`Upload failed while reading the server response`)))
      }
    }
    xhr.onerror = () => reject(new Error(i18n._(msg`Network error while uploading media`)))
    xhr.send(form)
  })
}

export async function createKbArticle(
  input: CreateKbArticleInput & {
    workspaceId: string
  }
): Promise<{ article: KbArticleDetailDto }> {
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
  const [workflowsRes, runsRes, macrosRes, slaRes] = await Promise.allSettled([
    ws.workflows.get(),
    ws['workflow-runs'].get(),
    ws.macros.get(),
    ws['sla-policies'].get()
  ])
  const safeList = <T>(res: PromiseSettledResult<any>, key: string): T[] => {
    if (res.status !== 'fulfilled') return []
    try {
      const value = unwrapAny(res.value)
      return Array.isArray(value?.[key]) ? (value[key] as T[]) : []
    } catch {
      return []
    }
  }
  const workflowsBlocked =
    workflowsRes.status === 'fulfilled' && workflowsRes.value?.error?.status === 403
  return {
    workflows: safeList<WorkflowRecordDto>(workflowsRes, 'workflows'),
    runs: safeList<WorkflowRunDto>(runsRes, 'runs'),
    macros: safeList<MacroDto>(macrosRes, 'macros'),
    slaPolicies: safeList<SlaPolicyDto>(slaRes, 'policies'),
    workflowsBlocked
  }
}

export async function deleteWorkflow(workspaceId: string, workflowId: string) {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).workflows({ workflowId }).delete()
  )
}

export async function validateWorkflow(workspaceId: string, yamlSource: string) {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).workflows.validate.post({ yamlSource })
  )
}

export async function simulateWorkflow(
  workspaceId: string,
  input: {
    yamlSource?: string
    definition?: WorkflowDefinition
    context: Record<string, unknown>
  }
): Promise<SimulateWorkflowResultDto> {
  return fetchJsonOrThrow<SimulateWorkflowResultDto>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/workflows/simulate`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input)
    }
  )
}

export async function saveWorkflow(workspaceId: string, yamlSource: string) {
  return unwrapAny(await automationApi.workspaces({ workspaceId }).workflows.post({ yamlSource }))
}

export async function updateWorkflow(
  workspaceId: string,
  workflowId: string,
  input:
    | string
    | {
        yamlSource?: string
        definition?: WorkflowDefinition
        enabled?: boolean
        name?: string
      }
) {
  const body = typeof input === 'string' ? { yamlSource: input } : input
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).workflows({ workflowId }).patch(body)
  )
}

export async function fetchMacros(workspaceId: string): Promise<{ macros: MacroDto[] }> {
  return unwrapAny(await automationApi.workspaces({ workspaceId }).macros.get())
}

export async function createMacro(
  workspaceId: string,
  input: {
    title: string
    shortcut: string | null
    bodyMarkdown: string
    actions?: WorkflowAction[]
    visibility?: 'personal' | 'workspace'
  }
): Promise<{ macro: MacroDto }> {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).macros.post({
      ...input,
      actions: input.actions ?? [],
      visibility: input.visibility ?? 'workspace'
    })
  )
}

export async function updateMacro(
  workspaceId: string,
  macroId: string,
  input: {
    title: string
    shortcut: string | null
    bodyMarkdown: string
    actions?: WorkflowAction[]
    visibility?: 'personal' | 'workspace'
  }
): Promise<{ macro: MacroDto }> {
  return unwrapAny(
    await automationApi
      .workspaces({ workspaceId })
      .macros({ macroId })
      .patch({
        ...input,
        actions: input.actions ?? [],
        visibility: input.visibility ?? 'workspace'
      })
  )
}

export async function deleteMacro(workspaceId: string, macroId: string): Promise<{ ok: boolean }> {
  return fetchJsonOrThrow<{ ok: boolean }>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/macros/${encodeURIComponent(macroId)}`,
    { method: 'DELETE' }
  )
}

export async function runMacroOnConversation(
  workspaceId: string,
  macroId: string,
  conversationId: string
): Promise<{ ok: true }> {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).macros({ macroId }).run.post({ conversationId })
  )
}

export async function upsertSlaPolicy(
  workspaceId: string,
  input: UpsertSlaPolicyInput,
  slaPolicyId?: string
): Promise<{ policy: SlaPolicyDto }> {
  const ws = automationApi.workspaces({ workspaceId })
  return unwrapAny(
    slaPolicyId
      ? await ws['sla-policies']({ slaPolicyId }).patch(input)
      : await ws['sla-policies'].post(input)
  )
}

export async function deleteSlaPolicy(
  workspaceId: string,
  slaPolicyId: string
): Promise<{ ok: boolean }> {
  return fetchJsonOrThrow<{ ok: boolean }>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/sla-policies/${encodeURIComponent(slaPolicyId)}`,
    { method: 'DELETE' }
  )
}

export async function fetchProactiveTriggers(
  workspaceId: string
): Promise<{ triggers: ProactiveTriggerDto[] }> {
  return fetchJsonOrThrow<{ triggers: ProactiveTriggerDto[] }>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/proactive-triggers`
  )
}

export async function upsertProactiveTrigger(
  workspaceId: string,
  input: UpsertProactiveTriggerInput,
  triggerId?: string
): Promise<{ trigger: ProactiveTriggerDto }> {
  const path = triggerId
    ? `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/proactive-triggers/${encodeURIComponent(triggerId)}`
    : `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/proactive-triggers`
  return fetchJsonOrThrow<{ trigger: ProactiveTriggerDto }>(path, {
    method: triggerId ? 'PATCH' : 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input)
  })
}

export async function deleteProactiveTrigger(
  workspaceId: string,
  triggerId: string
): Promise<{ ok: boolean }> {
  return fetchJsonOrThrow<{ ok: boolean }>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/proactive-triggers/${encodeURIComponent(triggerId)}`,
    { method: 'DELETE' }
  )
}

export async function fetchAssignmentPolicies(
  workspaceId: string
): Promise<{ policies: AssignmentPolicyDto[] }> {
  return unwrapAny(await automationApi.workspaces({ workspaceId })['assignment-policies'].get())
}

export async function upsertAssignmentPolicy(
  workspaceId: string,
  input: UpsertAssignmentPolicyInput,
  policyId?: string
): Promise<{ policy: AssignmentPolicyDto }> {
  const ws = automationApi.workspaces({ workspaceId })
  return unwrapAny(
    policyId
      ? await ws['assignment-policies']({ policyId }).patch(input)
      : await ws['assignment-policies'].post(input)
  )
}

export async function deleteAssignmentPolicy(
  workspaceId: string,
  policyId: string
): Promise<{ ok: true }> {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId })['assignment-policies']({ policyId }).delete()
  )
}

export async function fetchWorkspaceLabels(
  workspaceId: string
): Promise<{ labels: WorkspaceLabelDto[] }> {
  return unwrapAny(await automationApi.workspaces({ workspaceId }).labels.get())
}

export async function upsertWorkspaceLabel(
  workspaceId: string,
  input: UpsertWorkspaceLabelInput,
  labelId?: string
): Promise<{ label: WorkspaceLabelDto }> {
  const ws = automationApi.workspaces({ workspaceId })
  return unwrapAny(
    labelId ? await ws.labels({ labelId }).patch(input) : await ws.labels.post(input)
  )
}

export async function deleteWorkspaceLabel(
  workspaceId: string,
  labelId: string
): Promise<{ ok: true }> {
  return unwrapAny(await automationApi.workspaces({ workspaceId }).labels({ labelId }).delete())
}

export async function fetchSavedViews(workspaceId: string): Promise<{ views: SavedViewDto[] }> {
  return unwrapAny(await automationApi.workspaces({ workspaceId })['saved-views'].get())
}

export async function upsertSavedView(
  workspaceId: string,
  input: UpsertSavedViewInput,
  viewId?: string
): Promise<{ view: SavedViewDto }> {
  const ws = automationApi.workspaces({ workspaceId })
  return unwrapAny(
    viewId ? await ws['saved-views']({ viewId }).patch(input) : await ws['saved-views'].post(input)
  )
}

export async function deleteSavedView(workspaceId: string, viewId: string): Promise<{ ok: true }> {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId })['saved-views']({ viewId }).delete()
  )
}

export async function bulkUpdateConversations(
  workspaceId: string,
  input: BulkUpdateConversationsInput
): Promise<{ updatedCount: number; conversations: ConversationSummaryDto[] }> {
  return unwrapAny(await automationApi.workspaces({ workspaceId }).conversations.bulk.post(input))
}

export async function sendConversationTranscript(
  workspaceId: string,
  conversationId: string,
  input: SendTranscriptInput
): Promise<{ ok: true }> {
  return unwrapAny(
    await automationApi
      .workspaces({ workspaceId })
      .conversations({ conversationId })
      .transcript.post(input)
  )
}

export async function fetchNotifications(
  workspaceId: string,
  unreadOnly = false
): Promise<{ notifications: AgentNotificationDto[]; unreadCount: number }> {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).notifications.get({
      query: { unreadOnly: unreadOnly ? 'true' : 'false', limit: 40 }
    })
  )
}

export async function markNotificationRead(
  workspaceId: string,
  notificationId: string
): Promise<{ notification: AgentNotificationDto }> {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).notifications({ notificationId }).read.post()
  )
}

export async function markAllNotificationsRead(workspaceId: string): Promise<{ ok: true }> {
  return unwrapAny(await automationApi.workspaces({ workspaceId }).notifications['read-all'].post())
}

export async function fetchNotificationPreferences(
  workspaceId: string
): Promise<{ preferences: NotificationPreferencesDto }> {
  return unwrapAny(await automationApi.workspaces({ workspaceId }).notifications.preferences.get())
}

export async function updateNotificationPreferences(
  workspaceId: string,
  input: UpdateNotificationPreferencesInput
): Promise<{ preferences: NotificationPreferencesDto }> {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).notifications.preferences.put(input)
  )
}

export async function fetchVapidPublicKey(
  workspaceId: string
): Promise<{ publicKey: string | null }> {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).notifications['vapid-public-key'].get()
  )
}

export async function registerPushSubscription(
  workspaceId: string,
  input: RegisterPushSubscriptionInput
): Promise<{ subscription: PushSubscriptionDto }> {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).notifications['push-subscriptions'].post(input)
  )
}

export async function fetchInboxUnreadCounts(workspaceId: string): Promise<InboxUnreadCountsDto> {
  return unwrapAny(await automationApi.workspaces({ workspaceId }).inbox['unread-counts'].get())
}

export async function markConversationRead(
  workspaceId: string,
  conversationId: string,
  lastReadSeq?: number
): Promise<{ ok: true }> {
  return unwrapAny(
    await automationApi
      .workspaces({ workspaceId })
      .conversations({ conversationId })
      .read.post(lastReadSeq !== undefined ? { lastReadSeq } : {})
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

export function integrationOAuthStartUrl(
  workspaceId: string,
  provider: 'slack' | 'linear' | 'github'
) {
  return buildApiUrl(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/integrations/oauth/${provider}/start`
  )
}

async function fetchJsonOrThrow<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(buildApiUrl(path), { credentials: 'include', ...init })
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok)
    throw new ApiError(res.status, body.error ?? i18n._(msg`Request failed (${res.status})`))
  return body as T
}

export async function fetchIntegrationSlackChannels(workspaceId: string, connectionId: string) {
  return fetchJsonOrThrow<{ channels: Array<{ id: string; name: string; private: boolean }> }>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/integrations/${encodeURIComponent(connectionId)}/slack-channels`
  )
}

export async function updateIntegrationConnection(
  workspaceId: string,
  connectionId: string,
  input: {
    defaultChannel?: string
    alertsOnly?: boolean
    owner?: string
    repo?: string
    teamId?: string
  }
) {
  return fetchJsonOrThrow<{ ok: true }>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/integrations/${encodeURIComponent(connectionId)}/config`,
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input)
    }
  )
}

export async function createIssue(
  workspaceId: string,
  input: {
    provider: 'github' | 'linear'
    conversationId: string
    connectionId?: string
    title: string
    body: string
  }
) {
  return unwrapAny(await automationApi.workspaces({ workspaceId }).integrations.issues.post(input))
}

export async function linkExistingIssue(
  workspaceId: string,
  input: {
    provider: 'github' | 'linear'
    conversationId: string
    externalId: string
    externalUrl?: string
  }
) {
  return unwrapAny(
    await automationApi.workspaces({ workspaceId }).integrations.issues.link.post(input)
  )
}

// ---------------------------------------------------------------------------
// M9: CRM — contacts, companies, notes, custom attributes, segments, CSV import
// ---------------------------------------------------------------------------

export interface ContactListFilters {
  search?: string
  segmentId?: string
  companyId?: string
  blocked?: boolean
  includeAnonymous?: boolean
  limit?: number
  cursor?: string
}

export async function fetchContacts(
  workspaceId: string,
  filters: ContactListFilters = {}
): Promise<{ contacts: ContactSummaryDto[]; nextCursor: string | null }> {
  const res = await server.workspaces({ workspaceId }).contacts.get({
    query: {
      ...(filters.search ? { search: filters.search } : {}),
      ...(filters.segmentId ? { segmentId: filters.segmentId } : {}),
      ...(filters.companyId ? { companyId: filters.companyId } : {}),
      ...(filters.blocked !== undefined ? { blocked: String(filters.blocked) as never } : {}),
      ...(filters.includeAnonymous ? { includeAnonymous: 'true' as never } : {}),
      ...(filters.limit !== undefined ? { limit: filters.limit } : {}),
      ...(filters.cursor ? { cursor: filters.cursor } : {})
    }
  })
  return unwrapEden(res)
}

export async function fetchContactDetail(
  workspaceId: string,
  contactId: string
): Promise<{ contact: ContactDetailDto }> {
  const res = await server.workspaces({ workspaceId }).contacts({ contactId }).get()
  return unwrapEden(res)
}

export async function createContact(input: {
  workspaceId: string
  data: UpsertContactInput
}): Promise<{ contact: ContactSummaryDto }> {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).contacts.post(input.data)
  return unwrapEden(res)
}

export async function updateContact(input: {
  workspaceId: string
  contactId: string
  data: Partial<UpsertContactInput>
}): Promise<{ contact: ContactSummaryDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .contacts({ contactId: input.contactId })
    .patch(input.data)
  return unwrapEden(res)
}

export async function deleteContact(input: {
  workspaceId: string
  contactId: string
}): Promise<{ ok: true }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .contacts({ contactId: input.contactId })
    .delete()
  return unwrapEden(res)
}

export async function blockContact(input: {
  workspaceId: string
  contactId: string
  data: BlockContactInput
}): Promise<{ contact: ContactSummaryDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .contacts({ contactId: input.contactId })
    .block.post(input.data)
  return unwrapEden(res)
}

export async function unblockContact(input: {
  workspaceId: string
  contactId: string
}): Promise<{ contact: ContactSummaryDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .contacts({ contactId: input.contactId })
    .unblock.post()
  return unwrapEden(res)
}

export async function mergeContacts(input: {
  workspaceId: string
  data: MergeContactsInputDto
}): Promise<{ mergedConversationIds: string[]; contact: ContactSummaryDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .contacts.merge.post(input.data)
  return unwrapEden(res)
}

export async function fetchContactConversations(input: {
  workspaceId: string
  contactId: string
}): Promise<{ conversations: ConversationSummaryDto[] }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .contacts({ contactId: input.contactId })
    .conversations.get()
  return unwrapEden(res)
}

export async function fetchContactNotes(input: {
  workspaceId: string
  contactId: string
}): Promise<{ notes: ContactNoteDto[] }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .contacts({ contactId: input.contactId })
    .notes.get()
  return unwrapEden(res)
}

export async function createContactNote(input: {
  workspaceId: string
  contactId: string
  data: CreateContactNoteInput
}): Promise<{ note: ContactNoteDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .contacts({ contactId: input.contactId })
    .notes.post(input.data)
  return unwrapEden(res)
}

export async function deleteContactNote(input: {
  workspaceId: string
  contactId: string
  noteId: string
}): Promise<{ ok: true }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .contacts({ contactId: input.contactId })
    .notes({ noteId: input.noteId })
    .delete()
  return unwrapEden(res)
}

// CSV export is a streaming download — returns the raw blob so the caller can save it.
export async function exportContactsCsv(
  workspaceId: string,
  filters: ContactListFilters = {}
): Promise<Blob> {
  const params = new URLSearchParams()
  if (filters.search) params.set('search', filters.search)
  if (filters.segmentId) params.set('segmentId', filters.segmentId)
  if (filters.companyId) params.set('companyId', filters.companyId)
  if (filters.blocked !== undefined) params.set('blocked', String(filters.blocked))
  if (filters.includeAnonymous) params.set('includeAnonymous', 'true')
  const qs = params.toString()
  const res = await fetch(
    buildApiUrl(`/api/v1/workspaces/${workspaceId}/contacts/export${qs ? `?${qs}` : ''}`),
    { credentials: 'include' }
  )
  if (!res.ok) throw new ApiError(res.status, i18n._(msg`Export failed (${res.status})`))
  return res.blob()
}

// CSV import uses multipart upload; Eden treaty types plain objects, so use fetch with FormData.
export async function importContactsCsv(input: {
  workspaceId: string
  file: File
  mapping: Record<string, string>
}): Promise<{ jobId: string; status: string }> {
  const form = new FormData()
  form.append('file', input.file)
  form.append('mapping', JSON.stringify(input.mapping))
  const res = await fetch(buildApiUrl(`/api/v1/workspaces/${input.workspaceId}/contacts/import`), {
    method: 'POST',
    credentials: 'include',
    body: form
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new ApiError(res.status, text || i18n._(msg`Import failed (${res.status})`))
  }
  return (await res.json()) as { jobId: string; status: string }
}

export interface ContactImportJobStatus {
  id: string
  status: string
  totalRows: number
  processedRows: number
  createdCount: number
  updatedCount: number
  skippedCount: number
  errorCount: number
  errors: Array<{ row: number; message: string }>
  createdAt: string
  completedAt: string | null
}

export async function fetchContactImportStatus(input: {
  workspaceId: string
  jobId: string
}): Promise<{ job: ContactImportJobStatus }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .contacts.import({ jobId: input.jobId })
    .get()
  return unwrapEden(res)
}

// Custom attribute definitions
export async function fetchCustomAttributes(
  workspaceId: string
): Promise<{ attributes: CustomAttributeDefinitionDto[] }> {
  const res = await server.workspaces({ workspaceId })['custom-attributes'].get()
  return unwrapEden(res)
}

export async function createCustomAttribute(input: {
  workspaceId: string
  data: UpsertCustomAttributeInput
}): Promise<{ attribute: CustomAttributeDefinitionDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    ['custom-attributes'].post(input.data)
  return unwrapEden(res)
}

export async function updateCustomAttribute(input: {
  workspaceId: string
  attributeId: string
  data: UpsertCustomAttributeInput
}): Promise<{ attribute: CustomAttributeDefinitionDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    ['custom-attributes']({ attributeId: input.attributeId })
    .patch(input.data)
  return unwrapEden(res)
}

export async function deleteCustomAttribute(input: {
  workspaceId: string
  attributeId: string
}): Promise<{ ok: true }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    ['custom-attributes']({ attributeId: input.attributeId })
    .delete()
  return unwrapEden(res)
}

// Saved segments
export async function fetchSavedSegments(
  workspaceId: string
): Promise<{ segments: SavedSegmentDto[] }> {
  const res = await server.workspaces({ workspaceId }).segments.get()
  // zod `.default([])` always materializes the inner filters array at runtime even
  // though Eden's static inference marks it optional.
  return unwrapEden(res) as { segments: SavedSegmentDto[] }
}

export async function createSavedSegment(input: {
  workspaceId: string
  data: UpsertSavedSegmentInput
}): Promise<{ segment: SavedSegmentDto }> {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).segments.post(input.data)
  return unwrapEden(res) as { segment: SavedSegmentDto }
}

export async function updateSavedSegment(input: {
  workspaceId: string
  segmentId: string
  data: UpsertSavedSegmentInput
}): Promise<{ segment: SavedSegmentDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .segments({ segmentId: input.segmentId })
    .patch(input.data)
  return unwrapEden(res) as { segment: SavedSegmentDto }
}

export async function deleteSavedSegment(input: {
  workspaceId: string
  segmentId: string
}): Promise<{ ok: true }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .segments({ segmentId: input.segmentId })
    .delete()
  return unwrapEden(res)
}

// Companies
export async function fetchCompanies(
  workspaceId: string,
  filters: { search?: string; segmentId?: string; limit?: number; cursor?: string } = {}
): Promise<{ companies: CompanyDto[]; nextCursor: string | null }> {
  const res = await server.workspaces({ workspaceId }).companies.get({
    query: {
      ...(filters.search ? { search: filters.search } : {}),
      ...(filters.segmentId ? { segmentId: filters.segmentId } : {}),
      ...(filters.limit !== undefined ? { limit: filters.limit } : {}),
      ...(filters.cursor ? { cursor: filters.cursor } : {})
    }
  })
  return unwrapEden(res)
}

export async function fetchCompanyDetail(
  workspaceId: string,
  companyId: string
): Promise<{
  company: CompanyDto
  contacts: ContactSummaryDto[]
  conversations: ConversationSummaryDto[]
  notes: ContactNoteDto[]
}> {
  const res = await server.workspaces({ workspaceId }).companies({ companyId }).get()
  return unwrapEden(res)
}

export async function createCompany(input: {
  workspaceId: string
  data: UpsertCompanyInput
}): Promise<{ company: CompanyDto }> {
  const res = await server.workspaces({ workspaceId: input.workspaceId }).companies.post(input.data)
  return unwrapEden(res)
}

export async function updateCompany(input: {
  workspaceId: string
  companyId: string
  data: Partial<UpsertCompanyInput>
}): Promise<{ company: CompanyDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .companies({ companyId: input.companyId })
    .patch(input.data)
  return unwrapEden(res)
}

export async function deleteCompany(input: {
  workspaceId: string
  companyId: string
}): Promise<{ ok: true }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .companies({ companyId: input.companyId })
    .delete()
  return unwrapEden(res)
}

export async function associateContactWithCompany(input: {
  workspaceId: string
  companyId: string
  contactId: string
}): Promise<{ contact: ContactSummaryDto }> {
  const res = await server
    .workspaces({ workspaceId: input.workspaceId })
    .companies({ companyId: input.companyId })
    ['associate-contact'].post({ contactId: input.contactId })
  return unwrapEden(res)
}

// M11: Multi-Assistant, Conversational Copilot, Editor AI, Translation, Triage, Monitors & Content Gaps
export async function fetchAiAgents(workspaceId: string): Promise<{ agents: AiAgentDto[] }> {
  return fetchJsonOrThrow(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/ai/agents`)
}

export async function createAiAgentRecord(input: {
  workspaceId: string
  data: UpsertAiAgentInput
}): Promise<{ agent: AiAgentDto }> {
  return fetchJsonOrThrow(`/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/agents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input.data)
  })
}

export async function updateAiAgentRecord(input: {
  workspaceId: string
  agentId: string
  data: UpsertAiAgentInput
}): Promise<{ agent: AiAgentDto }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/agents/${encodeURIComponent(input.agentId)}`,
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input.data)
    }
  )
}

export async function deleteAiAgentRecord(input: {
  workspaceId: string
  agentId: string
}): Promise<{ ok: true }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/agents/${encodeURIComponent(input.agentId)}`,
    { method: 'DELETE' }
  )
}

export async function saveAiAgentBindings(input: {
  workspaceId: string
  agentId: string
  bindings: AiAgentChannelBindingInput[]
}) {
  return fetchJsonOrThrow<{ bindings: AiAgentDto['bindings'] }>(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/agents/${encodeURIComponent(input.agentId)}/bindings`,
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bindings: input.bindings })
    }
  )
}

export async function assignConversationToAi(input: {
  workspaceId: string
  conversationId: string
  aiAgentId?: string
}): Promise<{ conversation: ConversationSummaryDto }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/conversations/${encodeURIComponent(input.conversationId)}/assign`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...(input.aiAgentId ? { aiAgentId: input.aiAgentId } : {}) })
    }
  )
}

export async function fetchCopilotThreads(
  workspaceId: string,
  conversationId?: string
): Promise<{ threads: CopilotThreadDto[] }> {
  const qs = conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : ''
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/ai/copilot/threads${qs}`
  )
}

export async function createCopilotThreadApi(input: {
  workspaceId: string
  conversationId?: string | null
  aiAgentId?: string | null
  title?: string | null
}): Promise<{ thread: CopilotThreadDto }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/copilot/threads`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        conversationId: input.conversationId ?? null,
        aiAgentId: input.aiAgentId ?? null,
        title: input.title ?? null
      })
    }
  )
}

export async function fetchCopilotMessages(
  workspaceId: string,
  threadId: string
): Promise<{ messages: CopilotMessageDto[] }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/ai/copilot/threads/${encodeURIComponent(threadId)}/messages`
  )
}

export async function sendCopilotMessageApi(input: {
  workspaceId: string
  threadId: string
  contentMarkdown: string
  includeCitations?: boolean
}): Promise<{ userMessage: CopilotMessageDto; assistantMessage: CopilotMessageDto }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/copilot/threads/${encodeURIComponent(input.threadId)}/messages`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contentMarkdown: input.contentMarkdown,
        includeCitations: input.includeCitations ?? true
      })
    }
  )
}

export async function runEditorAssistApi(input: {
  workspaceId: string
  action: AiEditorAction
  text: string
  conversationId?: string
}): Promise<{ resultMarkdown: string }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/editor-assist`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: input.action,
        text: input.text,
        ...(input.conversationId ? { conversationId: input.conversationId } : {})
      })
    }
  )
}

export async function translateTextApi(input: {
  workspaceId: string
  text?: string
  timelineEventId?: string
  conversationId?: string
  targetLocale: string
}): Promise<{ translatedText: string; detectedSourceLocale: string; targetLocale: string }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/translate`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input)
    }
  )
}

export async function suggestTriageApi(input: {
  workspaceId: string
  conversationId: string
}): Promise<{ suggestion: AiTriageOutput }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/conversations/${encodeURIComponent(input.conversationId)}/triage`,
    { method: 'POST' }
  )
}

export async function fetchAiMonitors(workspaceId: string): Promise<{ monitors: AiMonitorDto[] }> {
  return fetchJsonOrThrow(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/ai/monitors`)
}

export async function createAiMonitorApi(input: {
  workspaceId: string
  data: UpsertAiMonitorInput
}): Promise<{ monitor: AiMonitorDto }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/monitors`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input.data)
    }
  )
}

export async function updateAiMonitorApi(input: {
  workspaceId: string
  monitorId: string
  data: UpsertAiMonitorInput
}): Promise<{ monitor: AiMonitorDto }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/monitors/${encodeURIComponent(input.monitorId)}`,
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input.data)
    }
  )
}

export async function deleteAiMonitorApi(input: {
  workspaceId: string
  monitorId: string
}): Promise<{ ok: true }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/monitors/${encodeURIComponent(input.monitorId)}`,
    { method: 'DELETE' }
  )
}

export async function backfillAiMonitorApi(input: {
  workspaceId: string
  monitorId: string
}): Promise<{ evaluated: number; matched: number }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/monitors/${encodeURIComponent(input.monitorId)}/backfill`,
    { method: 'POST' }
  )
}

export async function fetchAiMonitorMatches(input: {
  workspaceId: string
  monitorId: string
  granularity?: 'hour' | 'day'
}): Promise<{
  monitor: AiMonitorDto
  matches: AiMonitorMatchDto[]
  trends: AiMonitorTrendBucketDto[]
}> {
  const qs = input.granularity ? `?granularity=${input.granularity}` : ''
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/monitors/${encodeURIComponent(input.monitorId)}/matches${qs}`
  )
}

export async function fetchAiKbSuggestions(
  workspaceId: string,
  status?: 'pending' | 'approved' | 'dismissed'
): Promise<{ suggestions: AiKbSuggestionDto[] }> {
  const qs = status ? `?status=${status}` : ''
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/ai/kb-suggestions${qs}`
  )
}

export async function mineAiKbSuggestions(
  workspaceId: string
): Promise<{ scanned: number; created: number }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/ai/kb-suggestions/mine`,
    { method: 'POST' }
  )
}

export async function approveAiKbSuggestionApi(input: {
  workspaceId: string
  suggestionId: string
  data: ApproveAiKbSuggestionInput
}): Promise<{ suggestion: AiKbSuggestionDto }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/kb-suggestions/${encodeURIComponent(input.suggestionId)}/approve`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input.data)
    }
  )
}

export async function dismissAiKbSuggestionApi(input: {
  workspaceId: string
  suggestionId: string
}): Promise<{ suggestion: AiKbSuggestionDto }> {
  return fetchJsonOrThrow(
    `/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/ai/kb-suggestions/${encodeURIComponent(input.suggestionId)}/dismiss`,
    { method: 'POST' }
  )
}
