import type { WorkflowAction, WorkflowDefinition } from '@subiza/shared'
import {
  type AiDetectsEvaluator,
  evaluateWorkflowCondition,
  evaluateWorkflowConditionAsync
} from './conditions'

export interface PlannedWorkflowAction {
  source: 'root' | 'branch'
  branchName?: string
  action: WorkflowAction
}

// Execution order is intentionally deterministic: root actions first, then branches in YAML order.
export function planWorkflowActions(
  definition: WorkflowDefinition,
  context: Record<string, unknown>
): PlannedWorkflowAction[] {
  if (!evaluateWorkflowCondition(definition.conditions, context)) return []

  const planned: PlannedWorkflowAction[] = definition.actions
    .filter((action) => evaluateWorkflowCondition(action.when, context))
    .map((action) => ({ source: 'root' as const, action }))

  for (const branch of definition.branches) {
    if (!evaluateWorkflowCondition(branch.conditions, context)) continue
    planned.push(
      ...branch.actions
        .filter((action) => evaluateWorkflowCondition(action.when, context))
        .map((action) => ({ source: 'branch' as const, branchName: branch.name, action }))
    )
  }

  return planned
}

export async function planWorkflowActionsAsync(
  definition: WorkflowDefinition,
  context: Record<string, unknown>,
  options: {
    evaluateAiDetects?: AiDetectsEvaluator | undefined
    cache?: Map<string, boolean> | undefined
  } = {}
): Promise<PlannedWorkflowAction[]> {
  const cache = options.cache ?? new Map<string, boolean>()
  const evalOpts = { evaluateAiDetects: options.evaluateAiDetects, cache }
  if (!(await evaluateWorkflowConditionAsync(definition.conditions, context, evalOpts))) return []

  const planned: PlannedWorkflowAction[] = []
  for (const action of definition.actions) {
    if (await evaluateWorkflowConditionAsync(action.when, context, evalOpts)) {
      planned.push({ source: 'root' as const, action })
    }
  }

  for (const branch of definition.branches) {
    if (!(await evaluateWorkflowConditionAsync(branch.conditions, context, evalOpts))) continue
    for (const action of branch.actions) {
      if (await evaluateWorkflowConditionAsync(action.when, context, evalOpts)) {
        planned.push({ source: 'branch' as const, branchName: branch.name, action })
      }
    }
  }

  return planned
}
