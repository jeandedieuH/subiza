import { describe, expect, it } from 'bun:test'
import type { BusinessHoursConfig, WorkflowDefinition } from '@subiza/shared'
import {
  addBusinessMinutes,
  computeConversationSlaStatus,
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

  it('blocks prototype traversal, deep condition nesting, and unsafe regexes', () => {
    expect(
      evaluateWorkflowCondition({ field: 'conversation.__proto__.polluted', op: 'exists' }, {})
    ).toBe(false)
    expect(
      evaluateWorkflowCondition(
        { field: 'conversation.subject', op: 'matches', value: '(a+)+$' },
        { conversation: { subject: 'aaaaaaa!' } }
      )
    ).toBe(false)

    let deep: { not: unknown } = {
      not: { field: 'conversation.priority', op: 'equals', value: 'low' }
    }
    for (let i = 0; i < 15; i += 1) {
      deep = { not: deep }
    }
    expect(evaluateWorkflowCondition(deep as never, { conversation: { priority: 'urgent' } })).toBe(
      false
    )
  })
})

describe('SLA business hours calculation', () => {
  const businessHours: BusinessHoursConfig = {
    timezone: 'America/New_York',
    holidays: ['2026-01-01'],
    schedule: {
      mon: [{ start: '09:00', end: '17:00' }],
      tue: [{ start: '09:00', end: '17:00' }],
      wed: [{ start: '09:00', end: '17:00' }],
      thu: [{ start: '09:00', end: '17:00' }],
      fri: [{ start: '09:00', end: '17:00' }],
      sat: [],
      sun: []
    }
  }

  it('rolls across holidays and weekends using exact IANA timezone rules', () => {
    // Wed Dec 31 2025 16:30 EST = 21:30Z -> 30 mins remaining before Jan 1 holiday -> rolls to Fri Jan 2 09:30 EST = 14:30Z
    const start = new Date('2025-12-31T21:30:00Z')
    const due = addBusinessMinutes(start, 60, businessHours)
    expect(due.toISOString()).toBe('2026-01-02T14:30:00.000Z')
  })

  it('handles multi-week durations and rejects invalid timezones', () => {
    const start = new Date('2026-01-05T14:00:00Z') // Mon 09:00 EST
    // 10 business days = 4800 minutes -> Fri Jan 16 17:00 EST = 22:00Z
    const due = addBusinessMinutes(start, 4800, businessHours)
    expect(due.toISOString()).toBe('2026-01-16T22:00:00.000Z')
    expect(() =>
      addBusinessMinutes(start, 60, { ...businessHours, timezone: 'Invalid/Timezone' })
    ).toThrow()
  })

  it('snaps sub-minute offsets cleanly when waiting for business hours to open', () => {
    // Mon 08:30:45 EST = 13:30:45Z -> waits until 09:00:00 EST (14:00:00Z), +30m = 14:30:00Z
    const start = new Date('2026-01-05T13:30:45.500Z')
    const due = addBusinessMinutes(start, 30, businessHours)
    expect(due.toISOString()).toBe('2026-01-05T14:30:00.000Z')
  })

  it('coerces numeric strings and comma lists in workflow conditions', () => {
    expect(
      evaluateWorkflowCondition(
        { field: 'contact.attributes.seats', op: 'gte', value: '10' },
        { contact: { attributes: { seats: 12 } } }
      )
    ).toBe(true)
    expect(
      evaluateWorkflowCondition(
        { field: 'conversation.channel', op: 'in', value: 'widget, email' },
        { conversation: { channel: 'email' } }
      )
    ).toBe(true)
    expect(
      evaluateWorkflowCondition(
        { field: 'conversation.channel', op: 'not_in', value: ['slack', 'discord'] },
        { conversation: { channel: 'email' } }
      )
    ).toBe(true)
  })

  it('computes live conversation SLA status for ok, warning, breached, and resolved threads', () => {
    const now = new Date('2026-01-05T15:00:00Z').getTime()
    expect(
      computeConversationSlaStatus({
        status: 'open',
        firstResponseDueAt: '2026-01-05T14:45:00Z',
        firstRespondedAt: null,
        resolutionDueAt: '2026-01-05T18:00:00Z',
        resolvedAt: null,
        nowMs: now
      })
    ).toBe('breached')

    expect(
      computeConversationSlaStatus({
        status: 'open',
        firstResponseDueAt: '2026-01-05T15:30:00Z',
        firstRespondedAt: null,
        resolutionDueAt: '2026-01-05T18:00:00Z',
        resolvedAt: null,
        metadata: { slaFirstResponseWarningAt: '2026-01-05T14:55:00Z' },
        nowMs: now
      })
    ).toBe('warning')

    expect(
      computeConversationSlaStatus({
        status: 'resolved',
        firstResponseDueAt: '2026-01-05T14:45:00Z',
        firstRespondedAt: '2026-01-05T14:30:00Z',
        resolutionDueAt: '2026-01-05T18:00:00Z',
        resolvedAt: '2026-01-05T14:50:00Z',
        nowMs: now
      })
    ).toBe('ok')
  })
})
