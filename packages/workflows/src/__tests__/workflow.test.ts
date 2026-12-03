import { describe, expect, it } from 'bun:test'
import type { WorkflowDefinition } from '@subiza/shared'
import {
  evaluateWorkflowCondition,
  parseWorkflowYaml,
  planWorkflowActions,
  workflowToYaml
} from '../index'

function mustDefinition(value: WorkflowDefinition | null): WorkflowDefinition {
  if (!value) throw new Error('Expected valid workflow definition')
  return value
}

const yaml = `version: 1
name: VIP escalation
enabled: true
trigger: conversation.created
conditions:
  all:
    - field: conversation.priority
      op: equals
      value: urgent
actions:
  - type: add_tags
    tags: [vip]
branches:
  - name: incidents
    conditions:
      field: conversation.channel
      op: equals
      value: widget
    actions:
      - type: set_status
        status: open
`

describe('workflow yaml and planner', () => {
  it('validates YAML and round-trips the same semantic definition', () => {
    const parsed = parseWorkflowYaml(yaml)
    expect(parsed.valid).toBe(true)
    expect(parsed.definition?.name).toBe('VIP escalation')
    const roundTrip = parseWorkflowYaml(workflowToYaml(mustDefinition(parsed.definition)))
    expect(roundTrip.valid).toBe(true)
    expect(roundTrip.definition).toEqual(parsed.definition)
  })

  it('evaluates deterministic root and branch actions', () => {
    const definition = mustDefinition(parseWorkflowYaml(yaml).definition)
    const context = { conversation: { priority: 'urgent', channel: 'widget' } }
    expect(evaluateWorkflowCondition(definition.conditions, context)).toBe(true)
    expect(planWorkflowActions(definition, context).map((item) => item.action.type)).toEqual([
      'add_tags',
      'set_status'
    ])
  })

  it('skips non-matching branches deterministically', () => {
    const definition = mustDefinition(parseWorkflowYaml(yaml).definition)
    const context = { conversation: { priority: 'urgent', channel: 'email' } }
    expect(planWorkflowActions(definition, context).map((item) => item.action.type)).toEqual([
      'add_tags'
    ])
  })
})
