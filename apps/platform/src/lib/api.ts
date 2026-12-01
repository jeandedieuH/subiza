import { treaty } from '@elysia/eden'
import type { App } from '@subiza/server/app'
import type {
  AttachmentDto,
  ContactDetailDto,
  ConversationSummaryDto,
  CreateEmailConnectionInput,
  CreateMessageInput,
  CreateTeamInput,
  EmailConnectionSummaryDto,
  EmailPreviewInput,
  EmailPreviewResponseDto,
  InboxView,
  InboxViewCountsDto,
  InitializeSetupInput,
  SetupStatusResponse,
  TeamSummary,
  TimelineEventDto,
  UpdateConversationInput,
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
