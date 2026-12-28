import {
  assignmentPolicySchema,
  flexibleIdSchema,
  macroSchema,
  runMacroInputSchema,
  savedViewSchema,
  simulateWorkflowInputSchema,
  simulateWorkflowResultSchema,
  slaPolicySchema,
  upsertAssignmentPolicySchema,
  upsertMacroInputSchema,
  upsertSavedViewSchema,
  upsertSlaPolicyInputSchema,
  upsertWorkflowInputSchema,
  upsertWorkspaceLabelSchema,
  validateWorkflowInputSchema,
  workflowRecordSchema,
  workflowRunSchema,
  workflowValidationResultSchema,
  workspaceLabelSchema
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
  assignmentPolicyParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    policyId: flexibleIdSchema('assignmentPolicy')
  }),
  labelParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    labelId: flexibleIdSchema('label')
  }),
  savedViewParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    viewId: flexibleIdSchema('savedView')
  }),
  upsertWorkflowBody: upsertWorkflowInputSchema,
  validateWorkflowBody: validateWorkflowInputSchema,
  simulateWorkflowBody: simulateWorkflowInputSchema,
  upsertSlaBody: upsertSlaPolicyInputSchema,
  upsertMacroBody: upsertMacroInputSchema,
  runMacroBody: runMacroInputSchema,
  upsertAssignmentPolicyBody: upsertAssignmentPolicySchema,
  upsertLabelBody: upsertWorkspaceLabelSchema,
  upsertSavedViewBody: upsertSavedViewSchema,
  assignmentPoliciesResponse: z.object({ policies: z.array(assignmentPolicySchema) }),
  assignmentPolicyResponse: z.object({ policy: assignmentPolicySchema }),
  labelsResponse: z.object({ labels: z.array(workspaceLabelSchema) }),
  labelResponse: z.object({ label: workspaceLabelSchema }),
  savedViewsResponse: z.object({ views: z.array(savedViewSchema) }),
  savedViewResponse: z.object({ view: savedViewSchema }),
  workflowsResponse: z.object({ workflows: z.array(workflowRecordSchema) }),
  workflowResponse: z.object({ workflow: workflowRecordSchema }),
  validationResponse: workflowValidationResultSchema,
  simulateResponse: simulateWorkflowResultSchema,
  runsResponse: z.object({ runs: z.array(workflowRunSchema) }),
  slaResponse: z.object({ policies: z.array(slaPolicySchema) }),
  slaItemResponse: z.object({ policy: slaPolicySchema }),
  macrosResponse: z.object({ macros: z.array(macroSchema) }),
  macroResponse: z.object({ macro: macroSchema }),
  exportResponse: z.object({ yamlSource: z.string() }),
  errorResponse: z.object({ error: z.string() })
}
