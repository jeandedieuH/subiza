import type {
  AgentNotificationDto,
  ApproveMcpToolInput,
  AttachmentDto,
  CompanyDto,
  ContactDetailDto,
  ContactNoteDto,
  ContactSummaryDto,
  ConversationSummaryDto,
  CopilotDraftOutput,
  CreateMessageInput,
  InboxUnreadCountsDto,
  InboxView,
  InboxViewCountsDto,
  InstanceInfo,
  McpApprovalDto,
  PushSubscriptionDto,
  TeamSummary,
  TimelineEventDto,
  UpdateConversationInput,
  WorkspaceLabelDto,
  WorkspaceMemberSummaryDto,
  WorkspaceSummary
} from '@subiza/shared'
import { type SessionUser, useSessionStore } from '../stores/session-store'
import { normalizeServerUrl } from './server-url'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export interface ConversationListResponse {
  conversations: ConversationSummaryDto[]
  counts: InboxViewCountsDto
  lastSeq: number
}

export interface ConversationDetailResponse {
  conversation: ConversationSummaryDto
  contact: ContactDetailDto
  events: TimelineEventDto[]
  lastSeq: number
}

export interface MacroSummaryDto {
  id: string
  name: string
  visibility: 'personal' | 'workspace'
  actionsJson: Array<{ type: string; params: Record<string, unknown> }>
}

export interface EmailSignInResult {
  requiresTwoFactor: boolean
  token: string | null
  pendingCookies: string | null
  user: SessionUser | null
}

function getClientContext() {
  const { serverUrl, authToken } = useSessionStore.getState()
  return { serverUrl, authToken }
}

async function parseError(res: Response): Promise<string> {
  const text = await res.text().catch(() => '')
  if (!text) return `Request failed (${res.status})`
  try {
    const parsed = JSON.parse(text) as { error?: unknown; message?: unknown }
    if (typeof parsed.error === 'string' && parsed.error.length > 0) return parsed.error
    if (typeof parsed.message === 'string' && parsed.message.length > 0) return parsed.message
  } catch {
    // Return plain text snippet
  }
  return text.slice(0, 180)
}

async function requestJson<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    baseUrlOverride?: string
    tokenOverride?: string | null
    extraHeaders?: Record<string, string>
  } = {}
): Promise<{ data: T; headers: Headers }> {
  const ctx = getClientContext()
  const baseUrl = normalizeServerUrl(options.baseUrlOverride ?? ctx.serverUrl)
  const token = options.tokenOverride !== undefined ? options.tokenOverride : ctx.authToken
  const url = new URL(path, baseUrl).toString()

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.extraHeaders
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(url, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  })

  if (!res.ok) {
    throw new ApiError(res.status, await parseError(res))
  }

  const text = await res.text()
  const data = (text ? JSON.parse(text) : {}) as T
  return { data, headers: res.headers }
}

/** Validates reachability & capabilities of a Subiza Cloud or self-hosted instance. */
export async function fetchInstanceInfo(rawServerUrl: string): Promise<{
  serverUrl: string
  instance: InstanceInfo
}> {
  const serverUrl = normalizeServerUrl(rawServerUrl)
  const { data } = await requestJson<InstanceInfo>('/api/v1/instance', {
    baseUrlOverride: serverUrl,
    tokenOverride: null
  })
  return { serverUrl, instance: data }
}

/** Signs in with email + password using Better Auth's Bearer token header (`set-auth-token`). */
export async function signInWithEmail(
  rawServerUrl: string,
  input: { email: string; password: string }
): Promise<EmailSignInResult> {
  const serverUrl = normalizeServerUrl(rawServerUrl)
  const { data, headers } = await requestJson<{
    twoFactorRedirect?: boolean
    token?: string
    user?: SessionUser
  }>('/api/auth/sign-in/email', {
    method: 'POST',
    baseUrlOverride: serverUrl,
    tokenOverride: null,
    body: {
      email: input.email.trim(),
      password: input.password
    }
  })

  const bearerToken = headers.get('set-auth-token') ?? data.token ?? null
  const setCookie = headers.get('set-cookie')

  if (data.twoFactorRedirect) {
    return {
      requiresTwoFactor: true,
      token: bearerToken,
      pendingCookies: setCookie,
      user: null
    }
  }

  if (!bearerToken || !data.user) {
    throw new ApiError(401, 'Server did not issue a mobile session token')
  }

  return {
    requiresTwoFactor: false,
    token: bearerToken,
    pendingCookies: null,
    user: data.user
  }
}

/** Completes Better Auth TOTP 2FA verification and captures the issued Bearer token. */
export async function verifyTwoFactorCode(
  rawServerUrl: string,
  input: {
    code: string
    mode: 'totp' | 'backup'
    pendingCookies?: string | null
    pendingToken?: string | null
  }
): Promise<{ token: string; user: SessionUser }> {
  const serverUrl = normalizeServerUrl(rawServerUrl)
  const endpoint =
    input.mode === 'totp'
      ? '/api/auth/two-factor/verify-totp'
      : '/api/auth/two-factor/verify-backup-code'
  const extraHeaders: Record<string, string> = {}
  if (input.pendingCookies) {
    extraHeaders.Cookie = input.pendingCookies
  }

  const { data, headers } = await requestJson<{ token?: string; user?: SessionUser }>(endpoint, {
    method: 'POST',
    baseUrlOverride: serverUrl,
    tokenOverride: input.pendingToken ?? null,
    extraHeaders,
    body: { code: input.code.trim(), trustDevice: true }
  })

  const bearerToken = headers.get('set-auth-token') ?? data.token ?? null
  if (!bearerToken) {
    throw new ApiError(401, '2FA verification did not return a session token')
  }

  let user = data.user
  if (!user) {
    const sessionRes = await fetchAuthSession(serverUrl, bearerToken)
    user = sessionRes.user
  }
  return { token: bearerToken, user }
}

export async function fetchAuthSession(
  serverUrlOverride?: string,
  tokenOverride?: string
): Promise<{ user: SessionUser }> {
  const { data } = await requestJson<{ user: SessionUser | null }>('/api/auth/get-session', {
    baseUrlOverride: serverUrlOverride,
    tokenOverride
  })
  if (!data.user) {
    throw new ApiError(401, 'Session expired')
  }
  return { user: data.user }
}

export async function signOutRequest(): Promise<void> {
  try {
    await requestJson('/api/auth/sign-out', { method: 'POST', body: {} })
  } catch {
    // Always allow local sign-out even if server is unreachable
  }
}

export async function fetchWorkspaces(): Promise<{ workspaces: WorkspaceSummary[] }> {
  const { data } = await requestJson<{ workspaces: WorkspaceSummary[] }>('/api/v1/workspaces')
  return data
}

export async function fetchWorkspaceMembers(
  workspaceId: string
): Promise<{ members: WorkspaceMemberSummaryDto[] }> {
  const { data } = await requestJson<{ members: WorkspaceMemberSummaryDto[] }>(
    `/api/v1/workspaces/${workspaceId}/members`
  )
  return data
}

export async function fetchTeams(workspaceId: string): Promise<{ teams: TeamSummary[] }> {
  const { data } = await requestJson<{ teams: TeamSummary[] }>(
    `/api/v1/workspaces/${workspaceId}/teams`
  )
  return data
}

export async function fetchLabels(workspaceId: string): Promise<{ labels: WorkspaceLabelDto[] }> {
  const { data } = await requestJson<{ labels: WorkspaceLabelDto[] }>(
    `/api/v1/workspaces/${workspaceId}/labels`
  )
  return data
}

export async function fetchConversations(
  workspaceId: string,
  params: { view?: InboxView; search?: string; limit?: number } = {}
): Promise<ConversationListResponse> {
  const search = new URLSearchParams()
  if (params.view) search.set('view', params.view)
  if (params.search) search.set('search', params.search)
  search.set('limit', String(params.limit ?? 35))
  const { data } = await requestJson<ConversationListResponse>(
    `/api/v1/workspaces/${workspaceId}/conversations?${search.toString()}`
  )
  return data
}

export async function fetchConversationDetail(
  workspaceId: string,
  conversationId: string
): Promise<ConversationDetailResponse> {
  const { data } = await requestJson<ConversationDetailResponse>(
    `/api/v1/workspaces/${workspaceId}/conversations/${conversationId}`
  )
  return data
}

export async function sendConversationMessage(
  workspaceId: string,
  conversationId: string,
  input: CreateMessageInput
): Promise<{ event: TimelineEventDto; conversation: ConversationSummaryDto }> {
  const { data } = await requestJson<{
    event: TimelineEventDto
    conversation: ConversationSummaryDto
  }>(`/api/v1/workspaces/${workspaceId}/conversations/${conversationId}/messages`, {
    method: 'POST',
    body: input
  })
  return data
}

export async function updateConversation(
  workspaceId: string,
  conversationId: string,
  input: UpdateConversationInput
): Promise<{ conversation: ConversationSummaryDto }> {
  const { data } = await requestJson<{ conversation: ConversationSummaryDto }>(
    `/api/v1/workspaces/${workspaceId}/conversations/${conversationId}`,
    {
      method: 'PATCH',
      body: input
    }
  )
  return data
}

export async function markConversationRead(
  workspaceId: string,
  conversationId: string,
  lastReadSeq?: number
): Promise<{ ok: true }> {
  const { data } = await requestJson<{ ok: true }>(
    `/api/v1/workspaces/${workspaceId}/conversations/${conversationId}/read`,
    {
      method: 'POST',
      body: lastReadSeq !== undefined ? { lastReadSeq } : {}
    }
  )
  return data
}

export async function fetchMacros(workspaceId: string): Promise<{ macros: MacroSummaryDto[] }> {
  const { data } = await requestJson<{ macros: MacroSummaryDto[] }>(
    `/api/v1/workspaces/${workspaceId}/macros`
  )
  return data
}

export async function runMacro(
  workspaceId: string,
  macroId: string,
  conversationId: string
): Promise<{ conversation?: ConversationSummaryDto }> {
  const { data } = await requestJson<{ conversation?: ConversationSummaryDto }>(
    `/api/v1/workspaces/${workspaceId}/macros/${macroId}/run`,
    {
      method: 'POST',
      body: { conversationId }
    }
  )
  return data
}

export async function generateCopilotDraft(
  workspaceId: string,
  conversationId: string,
  instruction?: string
): Promise<CopilotDraftOutput> {
  const { data } = await requestJson<{ draft: CopilotDraftOutput }>(
    `/api/v1/workspaces/${workspaceId}/ai/conversations/${conversationId}/copilot`,
    {
      method: 'POST',
      body: instruction ? { instruction } : {}
    }
  )
  return data.draft
}

export async function fetchMcpApprovals(
  workspaceId: string,
  conversationId: string
): Promise<{ approvals: McpApprovalDto[] }> {
  const { data } = await requestJson<{ approvals: McpApprovalDto[] }>(
    `/api/v1/workspaces/${workspaceId}/mcp/approvals?conversationId=${encodeURIComponent(conversationId)}`
  )
  return data
}

export async function approveMcpTool(
  workspaceId: string,
  approvalId: string,
  input: ApproveMcpToolInput = {}
): Promise<{ approval: McpApprovalDto }> {
  const { data } = await requestJson<{ approval: McpApprovalDto }>(
    `/api/v1/workspaces/${workspaceId}/mcp/approvals/${approvalId}/approve`,
    {
      method: 'POST',
      body: input
    }
  )
  return data
}

export async function rejectMcpTool(
  workspaceId: string,
  approvalId: string,
  reason?: string
): Promise<{ approval: McpApprovalDto }> {
  const { data } = await requestJson<{ approval: McpApprovalDto }>(
    `/api/v1/workspaces/${workspaceId}/mcp/approvals/${approvalId}/reject`,
    {
      method: 'POST',
      body: reason ? { reason } : {}
    }
  )
  return data
}

export async function uploadAttachment(
  workspaceId: string,
  file: { uri: string; name: string; mimeType: string }
): Promise<AttachmentDto> {
  const { serverUrl, authToken } = getClientContext()
  const form = new FormData()
  form.append('file', {
    uri: file.uri,
    name: file.name,
    type: file.mimeType
  } as unknown as Blob)

  const url = new URL(
    `/api/v1/workspaces/${workspaceId}/attachments`,
    normalizeServerUrl(serverUrl)
  ).toString()
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    },
    body: form as unknown as RequestInit['body']
  })
  if (!res.ok) {
    throw new ApiError(res.status, await parseError(res))
  }
  const payload = (await res.json()) as { attachment: AttachmentDto }
  return payload.attachment
}

/** Builds an authenticated `{ uri, headers }` source for `expo-image` and `expo-audio` Range streaming. */
export function buildAuthenticatedMediaSource(rawPathOrUrl: string): {
  uri: string
  headers: Record<string, string>
} {
  const { serverUrl, authToken } = getClientContext()
  const uri = rawPathOrUrl.startsWith('http')
    ? rawPathOrUrl
    : new URL(rawPathOrUrl, normalizeServerUrl(serverUrl)).toString()
  return {
    uri,
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
  }
}

export async function fetchContacts(
  workspaceId: string,
  params: { search?: string; limit?: number } = {}
): Promise<{ contacts: ContactSummaryDto[] }> {
  const search = new URLSearchParams()
  if (params.search) search.set('search', params.search)
  search.set('limit', String(params.limit ?? 50))
  const { data } = await requestJson<{ contacts: ContactSummaryDto[] }>(
    `/api/v1/workspaces/${workspaceId}/contacts?${search.toString()}`
  )
  return data
}

export async function fetchContactDetail(
  workspaceId: string,
  contactId: string
): Promise<{ contact: ContactDetailDto }> {
  const { data } = await requestJson<{ contact: ContactDetailDto }>(
    `/api/v1/workspaces/${workspaceId}/contacts/${contactId}`
  )
  return data
}

export async function fetchContactNotes(
  workspaceId: string,
  contactId: string
): Promise<{ notes: ContactNoteDto[] }> {
  const { data } = await requestJson<{ notes: ContactNoteDto[] }>(
    `/api/v1/workspaces/${workspaceId}/contacts/${contactId}/notes`
  )
  return data
}

export async function createContactNote(
  workspaceId: string,
  contactId: string,
  bodyMarkdown: string
): Promise<{ note: ContactNoteDto }> {
  const { data } = await requestJson<{ note: ContactNoteDto }>(
    `/api/v1/workspaces/${workspaceId}/contacts/${contactId}/notes`,
    {
      method: 'POST',
      body: { bodyMarkdown }
    }
  )
  return data
}

export async function fetchContactConversations(
  workspaceId: string,
  contactId: string
): Promise<{ conversations: ConversationSummaryDto[] }> {
  const { data } = await requestJson<{ conversations: ConversationSummaryDto[] }>(
    `/api/v1/workspaces/${workspaceId}/contacts/${contactId}/conversations`
  )
  return data
}

export async function fetchCompanies(
  workspaceId: string,
  params: { search?: string; limit?: number } = {}
): Promise<{ companies: CompanyDto[] }> {
  const search = new URLSearchParams()
  if (params.search) search.set('search', params.search)
  search.set('limit', String(params.limit ?? 50))
  const { data } = await requestJson<{ companies: CompanyDto[] }>(
    `/api/v1/workspaces/${workspaceId}/companies?${search.toString()}`
  )
  return data
}

export async function fetchCompanyDetail(
  workspaceId: string,
  companyId: string
): Promise<{ company: CompanyDto; contacts: ContactSummaryDto[] }> {
  const { data } = await requestJson<{ company: CompanyDto; contacts: ContactSummaryDto[] }>(
    `/api/v1/workspaces/${workspaceId}/companies/${companyId}`
  )
  return data
}

export async function fetchNotifications(
  workspaceId: string,
  params: { unreadOnly?: boolean; limit?: number } = {}
): Promise<{ notifications: AgentNotificationDto[]; unreadCount: number }> {
  const search = new URLSearchParams()
  if (params.unreadOnly) search.set('unreadOnly', 'true')
  search.set('limit', String(params.limit ?? 50))
  const { data } = await requestJson<{
    notifications: AgentNotificationDto[]
    unreadCount: number
  }>(`/api/v1/workspaces/${workspaceId}/notifications?${search.toString()}`)
  return data
}

export async function markNotificationRead(
  workspaceId: string,
  notificationId: string
): Promise<{ notification: AgentNotificationDto }> {
  const { data } = await requestJson<{ notification: AgentNotificationDto }>(
    `/api/v1/workspaces/${workspaceId}/notifications/${notificationId}/read`,
    { method: 'POST', body: {} }
  )
  return data
}

export async function markAllNotificationsRead(workspaceId: string): Promise<{ ok: true }> {
  const { data } = await requestJson<{ ok: true }>(
    `/api/v1/workspaces/${workspaceId}/notifications/read-all`,
    { method: 'POST', body: {} }
  )
  return data
}

export async function fetchInboxUnreadCounts(workspaceId: string): Promise<InboxUnreadCountsDto> {
  const { data } = await requestJson<InboxUnreadCountsDto>(
    `/api/v1/workspaces/${workspaceId}/inbox/unread-counts`
  )
  return data
}

export async function registerExpoPushToken(
  workspaceId: string,
  token: string,
  deviceName?: string
): Promise<{ subscription: PushSubscriptionDto }> {
  const { data } = await requestJson<{ subscription: PushSubscriptionDto }>(
    `/api/v1/workspaces/${workspaceId}/notifications/push-subscriptions`,
    {
      method: 'POST',
      body: {
        kind: 'expo',
        endpointOrToken: token,
        deviceName
      }
    }
  )
  return data
}
