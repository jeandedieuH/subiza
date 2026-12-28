import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import type { WorkflowDefinition } from '@subiza/shared'

export interface WorkflowTemplate {
  id: string
  title: MessageDescriptor
  description: MessageDescriptor
  definition: WorkflowDefinition
}

export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  {
    id: 'vip-escalation',
    title: msg`VIP Escalation`,
    description: msg`Tag urgent conversations and notify your support team`,
    definition: {
      version: 1,
      name: 'VIP Escalation',
      enabled: true,
      trigger: 'conversation.created',
      conditions: {
        all: [{ field: 'conversation.priority', op: 'equals', value: 'urgent' }]
      },
      actions: [
        { type: 'add_tags', tags: ['vip', 'urgent-review'] },
        {
          type: 'reply_template',
          visibility: 'internal',
          bodyMarkdown:
            'Urgent thread opened by {{contact.name}} ({{contact.email}}). Prioritize first response.'
        }
      ],
      branches: []
    }
  },
  {
    id: 'sla-breach-alert',
    title: msg`SLA Breach Alert`,
    description: msg`Alert Slack and escalate priority whenever an SLA breaches`,
    definition: {
      version: 1,
      name: 'SLA Breach Alert',
      enabled: true,
      trigger: 'sla.breached',
      conditions: undefined,
      actions: [
        { type: 'set_priority', priority: 'urgent' },
        { type: 'add_tags', tags: ['sla-breached'] },
        {
          type: 'send_slack_alert',
          channel: '#support-escalations',
          text: 'SLA breached on {{conversation.id}} ({{conversation.subject}}) for {{contact.name}}.'
        }
      ],
      branches: []
    }
  },
  {
    id: 'billing-triage',
    title: msg`Billing Auto-Triage`,
    description: msg`Detect billing/invoice requests and tag automatically`,
    definition: {
      version: 1,
      name: 'Billing Auto-Triage',
      enabled: true,
      trigger: 'timeline_event.created',
      conditions: {
        all: [
          { field: 'event.actorType', op: 'equals', value: 'contact' },
          { field: 'event.body', op: 'contains', value: 'invoice' }
        ]
      },
      actions: [
        { type: 'add_tags', tags: ['billing'] },
        { type: 'set_priority', priority: 'high' }
      ],
      branches: []
    }
  },
  {
    id: 'ai-handoff',
    title: msg`AI Escalation Follow-up`,
    description: msg`Add an internal note and raise priority when AI hands off`,
    definition: {
      version: 1,
      name: 'AI Escalation Follow-up',
      enabled: true,
      trigger: 'ai.escalated',
      conditions: undefined,
      actions: [
        { type: 'add_tags', tags: ['ai-handoff'] },
        { type: 'set_priority', priority: 'high' },
        {
          type: 'reply_template',
          visibility: 'internal',
          bodyMarkdown: 'AI escalated this conversation. Review customer context before replying.'
        }
      ],
      branches: []
    }
  }
]
