import {
  flexibleIdSchema,
  macroSchema,
  runMacroInputSchema,
  slaPolicySchema,
  upsertMacroInputSchema,
  upsertSlaPolicyInputSchema,
  upsertWorkflowInputSchema,
  validateWorkflowInputSchema,
  workflowRecordSchema,
  workflowRunSchema,
  workflowValidationResultSchema
} from '@subiza/shared'
import { z } from 'zod'

export const AutomationModel = {
  workspaceParams: z.object({ workspaceId: flexibleIdSchema('workspace') }),
  workflowParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    workflowId: flexibleIdSchema('workflow')
  }),
  slaParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    slaPolicyId: z.string().uuid()
  }),
  macroParams: z.object({ workspaceId: flexibleIdSchema('workspace'), macroId: z.string().uuid() }),
  upsertWorkflowBody: upsertWorkflowInputSchema,
  validateWorkflowBody: validateWorkflowInputSchema,
  upsertSlaBody: upsertSlaPolicyInputSchema,
  upsertMacroBody: upsertMacroInputSchema,
  runMacroBody: runMacroInputSchema,
  workflowsResponse: z.object({ workflows: z.array(workflowRecordSchema) }),
  workflowResponse: z.object({ workflow: workflowRecordSchema }),
  validationResponse: workflowValidationResultSchema,
  runsResponse: z.object({ runs: z.array(workflowRunSchema) }),
  slaResponse: z.object({ policies: z.array(slaPolicySchema) }),
  slaItemResponse: z.object({ policy: slaPolicySchema }),
  macrosResponse: z.object({ macros: z.array(macroSchema) }),
  macroResponse: z.object({ macro: macroSchema }),
  exportResponse: z.object({ yamlSource: z.string() }),
  errorResponse: z.object({ error: z.string() })
}
