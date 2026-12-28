import { z } from 'zod'
import {
  CONVERSATION_PRIORITY_VALUES,
  CONVERSATION_STATUS_VALUES,
  WORKFLOW_CONDITION_OPERATOR_VALUES,
  WORKFLOW_TRIGGER_VALUES
} from '../constants'
import { httpUrlSchema } from './url'

export interface WorkflowConditionLeaf {
  field: string
  op: (typeof WORKFLOW_CONDITION_OPERATOR_VALUES)[number]
  value?: unknown
}

export interface WorkflowConditionGroup {
  all?: WorkflowConditionNode[]
  any?: WorkflowConditionNode[]
  not?: WorkflowConditionNode
}

export type WorkflowConditionNode = WorkflowConditionLeaf | WorkflowConditionGroup

export const workflowConditionLeafSchema = z.object({
  field: z.string().trim().min(1).max(240),
  op: z.enum(WORKFLOW_CONDITION_OPERATOR_VALUES),
  value: z.unknown().optional()
})

export const workflowConditionGroupSchema: z.ZodType<WorkflowConditionGroup> = z.lazy(() =>
  z
    .object({
      all: z.array(workflowConditionNodeSchema).optional(),
      any: z.array(workflowConditionNodeSchema).optional(),
      not: workflowConditionNodeSchema.optional()
    })
    .refine((value) => Boolean(value.all?.length || value.any?.length || value.not), {
      message: 'Condition group must contain all, any, or not'
    })
) as z.ZodType<WorkflowConditionGroup>

export const workflowConditionNodeSchema: z.ZodType<WorkflowConditionNode> = z.lazy(() =>
  z.union([workflowConditionLeafSchema, workflowConditionGroupSchema])
) as z.ZodType<WorkflowConditionNode>

const actionWhenSchema = workflowConditionNodeSchema.optional()

export const workflowActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('assign_agent'),
    agentId: z.string().trim().min(1).optional(),
    agentEmail: z.string().email().optional(),
    when: actionWhenSchema
  }),
  z.object({
    type: z.literal('assign_team'),
    teamId: z.string().trim().min(1).optional(),
    teamSlug: z.string().trim().min(1).optional(),
    strategy: z.enum(['manual', 'round_robin', 'load_balanced']).optional(),
    when: actionWhenSchema
  }),
  z.object({
    type: z.literal('add_tags'),
    tags: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
    when: actionWhenSchema
  }),
  z.object({
    type: z.literal('remove_tags'),
    tags: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
    when: actionWhenSchema
  }),
  z.object({
    type: z.literal('set_priority'),
    priority: z.enum(CONVERSATION_PRIORITY_VALUES),
    when: actionWhenSchema
  }),
  z.object({
    type: z.literal('set_status'),
    status: z.enum(CONVERSATION_STATUS_VALUES),
    snoozeMinutes: z.number().int().min(1).max(43_200).optional(),
    when: actionWhenSchema
  }),
  z.object({
    type: z.literal('reply_template'),
    bodyMarkdown: z.string().trim().min(1).max(20_000),
    visibility: z.enum(['public', 'internal']).default('public'),
    when: actionWhenSchema
  }),
  z.object({
    type: z.literal('trigger_ai_agent'),
    when: actionWhenSchema
  }),
  z.object({
    type: z.literal('send_webhook'),
    url: httpUrlSchema,
    method: z.enum(['POST', 'PUT', 'PATCH']).default('POST'),
    headers: z.record(z.string(), z.string()).default({}),
    bodyTemplate: z.string().max(20_000).optional(),
    when: actionWhenSchema
  }),
  z.object({
    type: z.literal('invoke_macro'),
    macroId: z.string().trim().min(1).optional(),
    shortcut: z.string().trim().min(1).max(80).optional(),
    when: actionWhenSchema
  }),
  z.object({
    type: z.literal('send_slack_alert'),
    channel: z.string().trim().min(1).max(120),
    text: z.string().trim().min(1).max(4000),
    when: actionWhenSchema
  }),
  z.object({
    type: z.literal('create_issue'),
    provider: z.enum(['github', 'linear']),
    connectionId: z.string().trim().min(1).optional(),
    title: z.string().trim().min(1).max(240),
    bodyTemplate: z.string().max(20_000).optional(),
    when: actionWhenSchema
  })
])

export type WorkflowAction = z.infer<typeof workflowActionSchema>

export const workflowBranchSchema = z.object({
  name: z.string().trim().min(1).max(120),
  conditions: workflowConditionNodeSchema,
  actions: z.array(workflowActionSchema).min(1)
})

export type WorkflowBranch = z.infer<typeof workflowBranchSchema>

export const workflowDefinitionSchema = z.object({
  version: z.literal(1).default(1),
  name: z.string().trim().min(1).max(160),
  enabled: z.boolean().default(true),
  trigger: z.enum(WORKFLOW_TRIGGER_VALUES),
  conditions: workflowConditionNodeSchema.optional(),
  actions: z.array(workflowActionSchema).default([]),
  branches: z.array(workflowBranchSchema).default([])
})

export type WorkflowDefinition = z.infer<typeof workflowDefinitionSchema>

export const workflowRecordSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  triggerType: z.enum(WORKFLOW_TRIGGER_VALUES),
  yamlSource: z.string(),
  definition: workflowDefinitionSchema,
  enabled: z.boolean(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type WorkflowRecordDto = z.infer<typeof workflowRecordSchema>

export const upsertWorkflowInputSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    yamlSource: z.string().min(1).optional(),
    definition: workflowDefinitionSchema.optional(),
    enabled: z.boolean().optional()
  })
  .refine((value) => Boolean(value.yamlSource || value.definition), {
    message: 'Provide either yamlSource or definition'
  })

export type UpsertWorkflowInput = z.infer<typeof upsertWorkflowInputSchema>

export const validateWorkflowInputSchema = z
  .object({
    yamlSource: z.string().min(1).optional(),
    definition: workflowDefinitionSchema.optional()
  })
  .refine((value) => Boolean(value.yamlSource || value.definition), {
    message: 'Provide either yamlSource or definition'
  })

export type ValidateWorkflowInput = z.infer<typeof validateWorkflowInputSchema>

export const workflowActionResultSchema = z.object({
  actionType: z.string(),
  status: z.enum(['executed', 'skipped', 'failed']),
  detail: z.string().optional(),
  error: z.string().optional()
})

export type WorkflowActionResult = z.infer<typeof workflowActionResultSchema>

export const workflowRunSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  workflowId: z.string(),
  workflowName: z.string().nullable().optional(),
  triggerType: z.enum(WORKFLOW_TRIGGER_VALUES),
  conversationId: z.string().nullable(),
  timelineEventId: z.string().nullable(),
  status: z.enum(['running', 'completed', 'partially_failed', 'failed', 'skipped']),
  actionResults: z.array(workflowActionResultSchema),
  error: z.string().nullable(),
  createdAt: z.string(),
  completedAt: z.string().nullable()
})

export type WorkflowRunDto = z.infer<typeof workflowRunSchema>

export const simulateWorkflowInputSchema = z
  .object({
    yamlSource: z.string().min(1).optional(),
    definition: workflowDefinitionSchema.optional(),
    context: z.record(z.string(), z.unknown()).default({})
  })
  .refine((value) => Boolean(value.yamlSource || value.definition), {
    message: 'Provide either yamlSource or definition'
  })

export type SimulateWorkflowInput = z.infer<typeof simulateWorkflowInputSchema>

export const simulateWorkflowResultSchema = z.object({
  valid: z.boolean(),
  errors: z.array(z.string()),
  entryConditionMatched: z.boolean(),
  matchedBranches: z.array(z.string()),
  plannedActions: z.array(
    z.object({
      source: z.enum(['root', 'branch']),
      branchName: z.string().optional(),
      action: workflowActionSchema
    })
  )
})

export type SimulateWorkflowResultDto = z.infer<typeof simulateWorkflowResultSchema>

export const workflowValidationResultSchema = z.object({
  valid: z.boolean(),
  definition: workflowDefinitionSchema.nullable(),
  yamlSource: z.string().nullable(),
  errors: z.array(z.string())
})

export type WorkflowValidationResultDto = z.infer<typeof workflowValidationResultSchema>

/** Checks whether a string is a recognized IANA timezone identifier (e.g. "America/New_York", "UTC"). */
export function isValidIanaTimezone(timezone: string): boolean {
  const trimmed = timezone.trim()
  if (!trimmed) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed })
    return true
  } catch {
    return false
  }
}

export const businessHoursPeriodSchema = z
  .object({
    start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm'),
    end: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, 'Expected HH:mm')
  })
  .refine((value) => value.start < value.end, {
    message: 'Closing time must be after opening time'
  })

export const businessHoursSchema = z.object({
  timezone: z.string().trim().min(1).default('UTC').refine(isValidIanaTimezone, {
    message: 'Invalid IANA timezone (e.g. UTC or America/New_York)'
  }),
  schedule: z
    .object({
      mon: z.array(businessHoursPeriodSchema).default([]),
      tue: z.array(businessHoursPeriodSchema).default([]),
      wed: z.array(businessHoursPeriodSchema).default([]),
      thu: z.array(businessHoursPeriodSchema).default([]),
      fri: z.array(businessHoursPeriodSchema).default([]),
      sat: z.array(businessHoursPeriodSchema).default([]),
      sun: z.array(businessHoursPeriodSchema).default([])
    })
    .default({
      mon: [],
      tue: [],
      wed: [],
      thu: [],
      fri: [],
      sat: [],
      sun: []
    }),
  holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).default([])
})

export type BusinessHoursConfig = z.infer<typeof businessHoursSchema>

export const slaPriorityTargetSchema = z
  .object({
    firstResponseMinutes: z.number().int().positive().max(100_000),
    resolutionMinutes: z.number().int().positive().max(500_000)
  })
  .refine((value) => value.resolutionMinutes >= value.firstResponseMinutes, {
    message: 'Resolution target must be greater than or equal to first response target'
  })

export const slaTargetsByPrioritySchema = z.object({
  urgent: slaPriorityTargetSchema,
  high: slaPriorityTargetSchema,
  normal: slaPriorityTargetSchema,
  low: slaPriorityTargetSchema
})

export type SlaTargetsByPriority = z.infer<typeof slaTargetsByPrioritySchema>

export const slaPolicySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  conditions: workflowConditionNodeSchema.nullable(),
  targetsByPriority: slaTargetsByPrioritySchema,
  businessHours: businessHoursSchema,
  warningThreshold: z.number().min(0.1).max(0.95),
  enabled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type SlaPolicyDto = z.infer<typeof slaPolicySchema>

export const upsertSlaPolicyInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  conditions: workflowConditionNodeSchema.nullable().default(null),
  targetsByPriority: slaTargetsByPrioritySchema,
  businessHours: businessHoursSchema,
  warningThreshold: z.number().min(0.1).max(0.95).default(0.8),
  enabled: z.boolean().default(true)
})

export type UpsertSlaPolicyInput = z.infer<typeof upsertSlaPolicyInputSchema>

export const macroSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  title: z.string(),
  shortcut: z.string().nullable(),
  bodyMarkdown: z.string(),
  actions: z.array(workflowActionSchema),
  visibility: z.enum(['personal', 'workspace']),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type MacroDto = z.infer<typeof macroSchema>

export const upsertMacroInputSchema = z.object({
  title: z.string().trim().min(1).max(160),
  shortcut: z.string().trim().min(1).max(80).nullable().default(null),
  bodyMarkdown: z.string().max(20_000).default(''),
  actions: z.array(workflowActionSchema).default([]),
  visibility: z.enum(['personal', 'workspace']).default('workspace')
})

export type UpsertMacroInput = z.infer<typeof upsertMacroInputSchema>

export const runMacroInputSchema = z.object({
  conversationId: z.string().trim().min(1)
})

export type RunMacroInput = z.infer<typeof runMacroInputSchema>
