import type { WorkflowAction, WorkflowDefinition } from '@subiza/shared'
import { evaluateWorkflowCondition } from './conditions'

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
