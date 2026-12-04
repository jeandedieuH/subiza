import {
  aiAgentSchema,
  aiConversationRunInputSchema,
  aiUsageLedgerEntrySchema,
  copilotDraftInputSchema,
  copilotDraftOutputSchema,
  flexibleIdSchema,
  managedAiStatusSchema,
  publicWorkspaceAiConfigSchema,
  upsertAiAgentInputSchema,
  upsertWorkspaceAiConfigInputSchema
} from '@subiza/shared'
import { z } from 'zod'

export const AiModel = {
  workspaceParams: z.object({
    workspaceId: flexibleIdSchema('workspace')
  }),
  conversationParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    conversationId: flexibleIdSchema('conversation')
  }),
  usageQuery: z.object({
    conversationId: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100)
  }),
  upsertWorkspaceConfigBody: upsertWorkspaceAiConfigInputSchema,
  upsertAgentBody: upsertAiAgentInputSchema,
  copilotBody: copilotDraftInputSchema,
  runBody: aiConversationRunInputSchema,
  configResponse: z.object({
    config: publicWorkspaceAiConfigSchema,
    agent: aiAgentSchema.nullable(),
    managed: managedAiStatusSchema.optional()
  }),
  workspaceConfigResponse: z.object({
    config: publicWorkspaceAiConfigSchema
  }),
  agentResponse: z.object({
    agent: aiAgentSchema
  }),
  usageResponse: z.object({
    entries: z.array(aiUsageLedgerEntrySchema)
  }),
  copilotResponse: z.object({
    draft: copilotDraftOutputSchema
  }),
  acceptedResponse: z.object({
    ok: z.boolean(),
    status: z.string().optional()
  }),
  errorResponse: z.object({
    error: z.string()
  })
}
