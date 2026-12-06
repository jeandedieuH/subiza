import { z } from 'zod'
import {
  AI_AUTONOMY_MODE_VALUES,
  AI_EDITOR_ACTION_VALUES,
  AI_INACTIVITY_MODE_VALUES,
  AI_KB_SUGGESTION_STATUS_VALUES,
  AI_PROVIDER_VALUES,
  AI_SENTIMENT_VALUES,
  AI_TIER_VALUES,
  CONVERSATION_CHANNEL_VALUES,
  CONVERSATION_PRIORITY_VALUES,
  MCP_APPROVAL_STATUS_VALUES,
  MCP_TOOL_POLICY_VALUES,
  MCP_TRANSPORT_VALUES
} from '../constants'
import { httpUrlSchema } from './url'

export const aiProviderSchema = z.enum(AI_PROVIDER_VALUES)

export const aiProviderConfigSchema = z.object({
  apiKey: z.string().min(1).optional(),
  baseUrl: httpUrlSchema.optional(),
  teamIdOrSlug: z.string().trim().min(1).max(160).optional(),
  enabled: z.boolean().default(true)
})

export type AiProviderConfig = z.infer<typeof aiProviderConfigSchema>

/** Secret BYOK payload encrypted into workspaces.ai_config_encrypted. */
export const workspaceAiConfigSchema = z.object({
  providers: z
    .object({
      gateway: aiProviderConfigSchema.optional(),
      openai: aiProviderConfigSchema.optional(),
      anthropic: aiProviderConfigSchema.optional(),
      gemini: aiProviderConfigSchema.optional(),
      openrouter: aiProviderConfigSchema.optional(),
      ollama: aiProviderConfigSchema.optional(),
      vllm: aiProviderConfigSchema.optional()
    })
    .default({})
})

export type WorkspaceAiConfig = z.infer<typeof workspaceAiConfigSchema>

const publicProviderSchema = z.object({
  configured: z.boolean(),
  enabled: z.boolean(),
  baseUrl: z.string().nullable()
})

export const publicWorkspaceAiConfigSchema = z.object({
  providers: z.object({
    gateway: publicProviderSchema.optional(),
    openai: publicProviderSchema,
    anthropic: publicProviderSchema,
    gemini: publicProviderSchema,
    openrouter: publicProviderSchema,
    ollama: publicProviderSchema,
    vllm: publicProviderSchema
  })
})

export type PublicWorkspaceAiConfig = z.infer<typeof publicWorkspaceAiConfigSchema>

export const upsertWorkspaceAiConfigInputSchema = z.object({
  providers: z.object({
    gateway: aiProviderConfigSchema.optional(),
    openai: aiProviderConfigSchema.optional(),
    anthropic: aiProviderConfigSchema.optional(),
    gemini: aiProviderConfigSchema.optional(),
    openrouter: aiProviderConfigSchema.optional(),
    ollama: aiProviderConfigSchema.optional(),
    vllm: aiProviderConfigSchema.optional()
  })
})

export type UpsertWorkspaceAiConfigInput = z.infer<typeof upsertWorkspaceAiConfigInputSchema>

export const aiModelRefSchema = z
  .string()
  .trim()
  .min(3)
  .max(240)
  .regex(
    /^(gateway|openai|anthropic|gemini|openrouter|ollama|vllm):[^\s:]+$/,
    'Use "<provider>:<model>" (for example gateway:openai/gpt-4.1-mini or openai:gpt-4o-mini)'
  )

export const aiAgentChannelBindingSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  aiAgentId: z.string(),
  channelConnectionId: z.string().nullable(),
  channelType: z.enum(CONVERSATION_CHANNEL_VALUES).nullable(),
  audienceRules: z.record(z.string(), z.unknown()),
  schedule: z.record(z.string(), z.unknown()),
  priority: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type AiAgentChannelBindingDto = z.infer<typeof aiAgentChannelBindingSchema>

export const aiAgentChannelBindingInputSchema = z.object({
  channelConnectionId: z.string().trim().min(1).nullable().optional(),
  channelType: z.enum(CONVERSATION_CHANNEL_VALUES).nullable().optional(),
  audienceRules: z.record(z.string(), z.unknown()).default({}),
  schedule: z.record(z.string(), z.unknown()).default({}),
  priority: z.number().int().min(-1000).max(1000).default(0)
})

export type AiAgentChannelBindingInput = z.infer<typeof aiAgentChannelBindingInputSchema>

export const upsertAiAgentBindingsInputSchema = z.object({
  bindings: z.array(aiAgentChannelBindingInputSchema).max(50)
})

export type UpsertAiAgentBindingsInput = z.infer<typeof upsertAiAgentBindingsInputSchema>

export const aiAgentSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  autonomyMode: z.enum(AI_AUTONOMY_MODE_VALUES),
  routerModel: z.string(),
  agentModel: z.string(),
  copilotModel: z.string(),
  confidenceThreshold: z.number().min(0).max(1),
  systemPrompt: z.string(),
  piiRedactionEnabled: z.boolean(),
  topicRules: z.record(z.string(), z.unknown()),
  inactivityMode: z.enum(AI_INACTIVITY_MODE_VALUES),
  inactivityMinutes: z.number().int().min(1).max(43_200),
  closingMessageMarkdown: z.string().nullable(),
  burstDebounceMs: z.number().int().min(0).max(30_000),
  memoryEnabled: z.boolean(),
  faqMiningEnabled: z.boolean(),
  includeCitations: z.boolean(),
  bindings: z.array(aiAgentChannelBindingSchema).optional(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type AiAgentDto = z.infer<typeof aiAgentSchema>

export const upsertAiAgentInputSchema = z.object({
  name: z.string().trim().min(2).max(120).default('Subiza AI'),
  autonomyMode: z.enum(AI_AUTONOMY_MODE_VALUES).default('copilot_only'),
  routerModel: aiModelRefSchema.default('openai:gpt-4o-mini'),
  agentModel: aiModelRefSchema.default('openai:gpt-4o-mini'),
  copilotModel: aiModelRefSchema.default('openai:gpt-4o'),
  confidenceThreshold: z.number().min(0).max(1).default(0.75),
  systemPrompt: z.string().trim().max(12_000).default(''),
  piiRedactionEnabled: z.boolean().default(true),
  topicRules: z.record(z.string(), z.unknown()).default({}),
  inactivityMode: z.enum(AI_INACTIVITY_MODE_VALUES).default('wait'),
  inactivityMinutes: z.number().int().min(1).max(43_200).default(1440),
  closingMessageMarkdown: z.string().trim().max(4000).nullable().default(null),
  burstDebounceMs: z.number().int().min(0).max(30_000).default(2500),
  memoryEnabled: z.boolean().default(false),
  faqMiningEnabled: z.boolean().default(false),
  includeCitations: z.boolean().default(true)
})

export type UpsertAiAgentInput = z.infer<typeof upsertAiAgentInputSchema>

export const assignAiAgentInputSchema = z.object({
  aiAgentId: z.string().trim().min(1).optional()
})

export type AssignAiAgentInput = z.infer<typeof assignAiAgentInputSchema>

export const aiCitationSchema = z.object({
  articleId: z.string().min(1),
  chunkId: z.string().min(1),
  title: z.string().min(1),
  excerpt: z.string().min(1).max(1200)
})

export type AiCitation = z.infer<typeof aiCitationSchema>

export const requestedToolCallSchema = z.object({
  serverId: z.string().optional(),
  toolName: z.string().trim().min(1).max(160),
  arguments: z.record(z.string(), z.unknown()).default({})
})

export type RequestedToolCall = z.infer<typeof requestedToolCallSchema>

/** Mandatory support-agent structured output contract. */
export const supportAgentOutputSchema = z.object({
  replyMarkdown: z.string().max(12_000).nullable(),
  confidence: z.number().min(0).max(1),
  citations: z.array(aiCitationSchema).max(8),
  sentiment: z.enum(AI_SENTIMENT_VALUES),
  detectedLanguage: z.string().trim().min(2).max(20),
  escalate: z.boolean(),
  escalationReason: z.string().max(500).nullable(),
  internalSummary: z.array(z.string().trim().min(1).max(280)).min(3).max(3),
  toolCalls: z.array(requestedToolCallSchema).max(3).default([])
})

export type SupportAgentOutput = z.infer<typeof supportAgentOutputSchema>

export const routerOutputSchema = z.object({
  intent: z.enum(['knowledge_question', 'action_request', 'smalltalk', 'human_request', 'other']),
  urgency: z.enum(['low', 'normal', 'high', 'urgent']),
  sentiment: z.enum(AI_SENTIMENT_VALUES),
  language: z.string().trim().min(2).max(20),
  requiresKnowledge: z.boolean(),
  requiresHuman: z.boolean()
})

export type RouterOutput = z.infer<typeof routerOutputSchema>

export const copilotDraftInputSchema = z.object({
  instructions: z.string().trim().max(2000).optional(),
  includeCitations: z.boolean().default(true)
})

export type CopilotDraftInput = z.infer<typeof copilotDraftInputSchema>

export const copilotDraftOutputSchema = z.object({
  draftMarkdown: z.string().min(1).max(12_000),
  confidence: z.number().min(0).max(1),
  citations: z.array(aiCitationSchema).max(8),
  internalSummary: z.array(z.string().trim().min(1).max(280)).min(3).max(3)
})

export type CopilotDraftOutput = z.infer<typeof copilotDraftOutputSchema>

export const aiUsageSchema = z.object({
  provider: z.string(),
  model: z.string(),
  tier: z.enum(AI_TIER_VALUES),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cachedTokens: z.number().int().nonnegative(),
  estimatedCostUsd: z.number().nonnegative().nullable(),
  latencyMs: z.number().int().nonnegative(),
  billingSource: z.enum(['managed', 'byok']).optional(),
  fallbackUsed: z.boolean().optional(),
  errorCode: z.string().nullable().optional()
})

export type AiUsageDto = z.infer<typeof aiUsageSchema>

export const aiUsageLedgerEntrySchema = aiUsageSchema.extend({
  id: z.string(),
  workspaceId: z.string(),
  conversationId: z.string().nullable(),
  timelineEventId: z.string().nullable(),
  createdAt: z.string()
})

export const managedAiStatusSchema = z.object({
  enabled: z.boolean(),
  allowByokOverride: z.boolean(),
  usingByok: z.boolean(),
  planTier: z.string(),
  killSwitchMode: z.enum(['active', 'copilot_only', 'paused']),
  effectiveModels: z.object({
    router: z.string(),
    supportAgent: z.string(),
    copilot: z.string(),
    embedding: z.string().nullable()
  }),
  monthlySpendUsd: z.number().nonnegative(),
  monthlyBudgetUsd: z.number().nonnegative().nullable(),
  monthlyTokensUsed: z.number().int().nonnegative(),
  monthlyTokenLimit: z.number().int().nonnegative().nullable(),
  quotaExceeded: z.boolean()
})

export type ManagedAiStatusDto = z.infer<typeof managedAiStatusSchema>

export type AiUsageLedgerEntryDto = z.infer<typeof aiUsageLedgerEntrySchema>

export const aiToolTraceSchema = z.object({
  serverId: z.string().nullable(),
  serverName: z.string(),
  toolName: z.string(),
  arguments: z.record(z.string(), z.unknown()),
  policy: z.enum(MCP_TOOL_POLICY_VALUES),
  status: z.enum(['executed', 'approval_required', 'rejected_policy', 'failed']),
  approvalId: z.string().nullable(),
  result: z.unknown().optional(),
  error: z.string().optional(),
  latencyMs: z.number().int().nonnegative().optional()
})

export type AiToolTrace = z.infer<typeof aiToolTraceSchema>

export const aiTraceSchema = z.object({
  turnId: z.string(),
  mode: z.enum(['autonomous', 'copilot']),
  router: routerOutputSchema.nullable(),
  retrievedChunkIds: z.array(z.string()),
  citations: z.array(aiCitationSchema),
  usage: z.array(aiUsageSchema),
  toolCalls: z.array(aiToolTraceSchema),
  piiRedaction: z.object({
    enabled: z.boolean(),
    placeholders: z.number().int().nonnegative()
  }),
  output: supportAgentOutputSchema.nullable(),
  createdAt: z.string()
})

export type AiTrace = z.infer<typeof aiTraceSchema>

export const mcpToolDefinitionSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(''),
  inputSchema: z.record(z.string(), z.unknown()).default({}),
  annotations: z.record(z.string(), z.unknown()).default({})
})

export type McpToolDefinition = z.infer<typeof mcpToolDefinitionSchema>

export const mcpGuardrailRuleSchema = z.object({
  type: z.enum(['string', 'number', 'boolean', 'array', 'object']).optional(),
  required: z.boolean().default(true),
  min: z.number().optional(),
  max: z.number().optional(),
  integer: z.boolean().optional(),
  pattern: z.string().max(500).optional(),
  enum: z.array(z.unknown()).max(100).optional(),
  maxItems: z.number().int().min(0).max(1000).optional()
})

export type McpGuardrailRule = z.infer<typeof mcpGuardrailRuleSchema>

export const mcpArgGuardrailsSchema = z.record(z.string(), mcpGuardrailRuleSchema)

export const createMcpServerInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  transport: z.enum(MCP_TRANSPORT_VALUES).default('streamable_http'),
  endpointUrl: httpUrlSchema,
  authHeaders: z.record(z.string(), z.string()).default({}),
  toolPolicies: z.record(z.string(), z.enum(MCP_TOOL_POLICY_VALUES)).default({}),
  argGuardrails: z.record(z.string(), mcpArgGuardrailsSchema).default({})
})

export type CreateMcpServerInput = z.infer<typeof createMcpServerInputSchema>

export const updateMcpServerInputSchema = createMcpServerInputSchema.partial()

export type UpdateMcpServerInput = z.infer<typeof updateMcpServerInputSchema>

export const mcpServerSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  transport: z.enum(MCP_TRANSPORT_VALUES),
  endpointUrl: z.string(),
  healthStatus: z.enum(['unknown', 'healthy', 'error']),
  lastSyncedAt: z.string().nullable(),
  lastError: z.string().nullable(),
  tools: z.array(mcpToolDefinitionSchema),
  toolPolicies: z.record(z.string(), z.enum(MCP_TOOL_POLICY_VALUES)),
  argGuardrails: z.record(z.string(), mcpArgGuardrailsSchema),
  hasAuthHeaders: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type McpServerDto = z.infer<typeof mcpServerSchema>

export const mcpApprovalSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  conversationId: z.string(),
  serverId: z.string(),
  serverName: z.string(),
  toolName: z.string(),
  arguments: z.record(z.string(), z.unknown()),
  approvedArguments: z.record(z.string(), z.unknown()).nullable(),
  status: z.enum(MCP_APPROVAL_STATUS_VALUES),
  requestEventId: z.string().nullable(),
  resolutionEventId: z.string().nullable(),
  resultJson: z.unknown().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  resolvedAt: z.string().nullable()
})

export type McpApprovalDto = z.infer<typeof mcpApprovalSchema>

export const approveMcpToolInputSchema = z.object({
  arguments: z.record(z.string(), z.unknown()).optional()
})

export type ApproveMcpToolInput = z.infer<typeof approveMcpToolInputSchema>

export const rejectMcpToolInputSchema = z.object({
  reason: z.string().trim().max(500).optional()
})

export type RejectMcpToolInput = z.infer<typeof rejectMcpToolInputSchema>

export const aiConversationRunInputSchema = z.object({
  copilotOnly: z.boolean().default(false),
  aiAgentId: z.string().trim().min(1).optional()
})

export type AiConversationRunInput = z.infer<typeof aiConversationRunInputSchema>

export const copilotStepSchema = z.object({
  kind: z.enum(['rag', 'reasoning', 'tool', 'summary']),
  label: z.string().min(1),
  detail: z.string().optional()
})

export type CopilotStepDto = z.infer<typeof copilotStepSchema>

export const copilotThreadSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  conversationId: z.string().nullable(),
  userId: z.string(),
  aiAgentId: z.string().nullable(),
  title: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type CopilotThreadDto = z.infer<typeof copilotThreadSchema>

export const copilotMessageSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  threadId: z.string(),
  role: z.enum(['user', 'assistant']),
  contentMarkdown: z.string(),
  steps: z.array(copilotStepSchema),
  citations: z.array(aiCitationSchema),
  suggestedReplyMarkdown: z.string().nullable(),
  createdAt: z.string()
})

export type CopilotMessageDto = z.infer<typeof copilotMessageSchema>

export const createCopilotThreadInputSchema = z.object({
  conversationId: z.string().trim().min(1).nullable().optional(),
  aiAgentId: z.string().trim().min(1).nullable().optional(),
  title: z.string().trim().max(160).nullable().optional()
})

export type CreateCopilotThreadInput = z.infer<typeof createCopilotThreadInputSchema>

export const sendCopilotMessageInputSchema = z.object({
  contentMarkdown: z.string().trim().min(1).max(6000),
  includeCitations: z.boolean().default(true)
})

export type SendCopilotMessageInput = z.infer<typeof sendCopilotMessageInputSchema>

export const editorAssistInputSchema = z.object({
  action: z.enum(AI_EDITOR_ACTION_VALUES),
  text: z.string().max(12_000).default(''),
  conversationId: z.string().trim().min(1).optional()
})

export type EditorAssistInput = z.infer<typeof editorAssistInputSchema>

export const editorAssistOutputSchema = z.object({
  resultMarkdown: z.string().min(1).max(12_000)
})

export type EditorAssistOutput = z.infer<typeof editorAssistOutputSchema>

export const translateInputSchema = z.object({
  text: z.string().trim().min(1).max(12_000).optional(),
  timelineEventId: z.string().trim().min(1).optional(),
  conversationId: z.string().trim().min(1).optional(),
  targetLocale: z.string().trim().min(2).max(20)
})

export type TranslateInput = z.infer<typeof translateInputSchema>

export const translateOutputSchema = z.object({
  translatedText: z.string(),
  detectedSourceLocale: z.string(),
  targetLocale: z.string()
})

export type TranslateOutput = z.infer<typeof translateOutputSchema>

export const aiTriageOutputSchema = z.object({
  priority: z.enum(CONVERSATION_PRIORITY_VALUES),
  labels: z.array(z.string().trim().min(1).max(64)).max(10),
  rationale: z.string().max(500)
})

export type AiTriageOutput = z.infer<typeof aiTriageOutputSchema>

export const aiMonitorSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  descriptionPrompt: z.string(),
  excludePrompt: z.string().nullable(),
  enabled: z.boolean(),
  lastBackfilledAt: z.string().nullable(),
  matchCount: z.number().int().nonnegative().optional(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type AiMonitorDto = z.infer<typeof aiMonitorSchema>

export const upsertAiMonitorInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  descriptionPrompt: z.string().trim().min(3).max(2000),
  excludePrompt: z.string().trim().max(1000).nullable().optional(),
  enabled: z.boolean().default(true)
})

export type UpsertAiMonitorInput = z.infer<typeof upsertAiMonitorInputSchema>

export const aiMonitorMatchSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  monitorId: z.string(),
  conversationId: z.string(),
  conversationSubject: z.string().nullable().optional(),
  contactName: z.string().nullable().optional(),
  channel: z.enum(CONVERSATION_CHANNEL_VALUES).optional(),
  status: z.string().optional(),
  matchedAt: z.string(),
  confidence: z.number().min(0).max(1),
  rationale: z.string().nullable()
})

export type AiMonitorMatchDto = z.infer<typeof aiMonitorMatchSchema>

export const aiMonitorTrendBucketSchema = z.object({
  bucket: z.string(),
  count: z.number().int().nonnegative()
})

export type AiMonitorTrendBucketDto = z.infer<typeof aiMonitorTrendBucketSchema>

export const aiKbSuggestionSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  aiAgentId: z.string().nullable(),
  sourceConversationId: z.string().nullable(),
  question: z.string(),
  proposedAnswerMarkdown: z.string(),
  status: z.enum(AI_KB_SUGGESTION_STATUS_VALUES),
  publishedArticleId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type AiKbSuggestionDto = z.infer<typeof aiKbSuggestionSchema>

export const approveAiKbSuggestionInputSchema = z.object({
  collectionId: z.string().trim().min(1),
  title: z.string().trim().min(2).max(200).optional(),
  bodyMarkdown: z.string().trim().min(10).max(60_000).optional(),
  publish: z.boolean().default(true)
})

export type ApproveAiKbSuggestionInput = z.infer<typeof approveAiKbSuggestionInputSchema>
