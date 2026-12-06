import { describe, expect, it } from 'bun:test'
import type { WorkflowDefinition } from '@subiza/shared'
import { evaluateWorkflowConditionAsync, planWorkflowActionsAsync } from '../index'

describe('workflow ai_detects and ai_not_detects conditions', () => {
  it('evaluates ai_detects / ai_not_detects and caches duplicate predicates per run', async () => {
    let calls = 0
    const evaluateAiDetects = async ({ predicate, text }: { predicate: string; text: string }) => {
      calls += 1
      return predicate.includes('billing') && text.toLowerCase().includes('invoice')
    }

    const definition: WorkflowDefinition = {
      version: 1,
      name: 'AI Billing Triage',
      enabled: true,
      trigger: 'timeline_event.created',
      conditions: {
        field: 'event.body',
        op: 'ai_detects',
        value: 'billing or invoice issue'
      },
      actions: [
        {
          type: 'add_tags',
          tags: ['billing'],
          when: {
            field: 'event.body',
            op: 'ai_detects',
            value: 'billing or invoice issue'
          }
        }
      ],
      branches: [
        {
          name: 'not_spam',
          conditions: {
            field: 'event.body',
            op: 'ai_not_detects',
            value: 'spam promotion'
          },
          actions: [{ type: 'set_priority', priority: 'high' }]
        }
      ]
    }

    const context = {
      event: { body: 'Hi, my latest invoice shows a duplicate charge.' }
    }

    const planned = await planWorkflowActionsAsync(definition, context, { evaluateAiDetects })
    expect(planned.map((p) => p.action.type)).toEqual(['add_tags', 'set_priority'])
    // Root condition + action.when share the exact same predicate+text, so only 2 distinct LLM calls ran.
    expect(calls).toBe(2)

    const negated = await evaluateWorkflowConditionAsync(
      { field: 'event.body', op: 'ai_not_detects', value: 'billing or invoice issue' },
      context,
      { evaluateAiDetects }
    )
    expect(negated).toBe(false)
  })
})
