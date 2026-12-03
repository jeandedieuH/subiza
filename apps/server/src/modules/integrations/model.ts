import {
  createIntegrationConnectionInputSchema,
  createIssueInputSchema,
  externalThreadLinkSchema,
  flexibleIdSchema,
  integrationActionResultSchema,
  integrationConnectionSummarySchema,
  linkExistingIssueInputSchema
} from '@subiza/shared'
import { z } from 'zod'

export const IntegrationModel = {
  workspaceParams: z.object({ workspaceId: flexibleIdSchema('workspace') }),
  connectionParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    connectionId: flexibleIdSchema('channelConnection')
  }),
  createConnectionBody: createIntegrationConnectionInputSchema,
  createIssueBody: createIssueInputSchema,
  linkIssueBody: linkExistingIssueInputSchema,
  connectionsResponse: z.object({ connections: z.array(integrationConnectionSummarySchema) }),
  connectionResponse: z.object({ connection: integrationConnectionSummarySchema }),
  linksResponse: z.object({ links: z.array(externalThreadLinkSchema) }),
  issueResponse: integrationActionResultSchema,
  errorResponse: z.object({ error: z.string() })
}
