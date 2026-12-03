import {
  approveMcpToolInputSchema,
  createMcpServerInputSchema,
  flexibleIdSchema,
  mcpApprovalSchema,
  mcpServerSchema,
  rejectMcpToolInputSchema,
  updateMcpServerInputSchema
} from '@subiza/shared'
import { z } from 'zod'

export const McpModel = {
  workspaceParams: z.object({
    workspaceId: flexibleIdSchema('workspace')
  }),
  serverParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    serverId: flexibleIdSchema('mcpServer')
  }),
  approvalParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    approvalId: flexibleIdSchema('mcpApproval')
  }),
  approvalsQuery: z.object({
    conversationId: z.string().optional()
  }),
  createServerBody: createMcpServerInputSchema,
  updateServerBody: updateMcpServerInputSchema,
  approveBody: approveMcpToolInputSchema,
  rejectBody: rejectMcpToolInputSchema,
  serversResponse: z.object({
    servers: z.array(mcpServerSchema)
  }),
  serverResponse: z.object({
    server: mcpServerSchema
  }),
  approvalsResponse: z.object({
    approvals: z.array(mcpApprovalSchema)
  }),
  approvalResponse: z.object({
    approval: mcpApprovalSchema
  }),
  acceptedResponse: z.object({
    ok: z.boolean()
  }),
  errorResponse: z.object({
    error: z.string()
  })
}
