import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type {
  MacroDto,
  TeamSummary,
  WorkflowAction,
  WorkspaceLabelDto,
  WorkspaceMemberSummaryDto
} from '@subiza/shared'
import { CONVERSATION_PRIORITY_VALUES, CONVERSATION_STATUS_VALUES } from '@subiza/shared'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { i18n } from '@/i18n'

export const WORKFLOW_ACTION_TYPES = [
  'assign_agent',
  'assign_team',
  'add_tags',
  'remove_tags',
  'set_priority',
  'set_status',
  'reply_template',
  'trigger_ai_agent',
  'send_webhook',
  'invoke_macro',
  'send_slack_alert',
  'create_issue'
] as const

export const ACTION_TYPE_LABELS: Record<(typeof WORKFLOW_ACTION_TYPES)[number], MessageDescriptor> =
  {
    assign_agent: msg`Assign to agent`,
    assign_team: msg`Assign to team`,
    add_tags: msg`Add labels / tags`,
    remove_tags: msg`Remove labels / tags`,
    set_priority: msg`Set priority`,
    set_status: msg`Set status`,
    reply_template: msg`Send reply or internal note`,
    trigger_ai_agent: msg`Trigger AI agent`,
    send_webhook: msg`Send outbound webhook`,
    invoke_macro: msg`Run macro`,
    send_slack_alert: msg`Send Slack alert`,
    create_issue: msg`Create GitHub / Linear issue`
  }

const TEMPLATE_VARIABLES = [
  '{{contact.name}}',
  '{{contact.email}}',
  '{{conversation.id}}',
  '{{conversation.subject}}'
] as const

const SLACK_TEMPLATE_HINT = '{{conversation.id}}, {{contact.name}}'

export function createDefaultWorkflowAction(
  type: (typeof WORKFLOW_ACTION_TYPES)[number]
): WorkflowAction {
  switch (type) {
    case 'assign_agent':
      return { type, agentEmail: '' }
    case 'assign_team':
      return { type, teamSlug: '', strategy: 'manual' }
    case 'add_tags':
    case 'remove_tags':
      return { type, tags: ['vip'] }
    case 'set_priority':
      return { type, priority: 'high' }
    case 'set_status':
      return { type, status: 'open' }
    case 'reply_template':
      return {
        type,
        bodyMarkdown: 'Thanks for reaching out — we are looking into this right away.',
        visibility: 'public'
      }
    case 'trigger_ai_agent':
      return { type }
    case 'send_webhook':
      return { type, url: 'https://example.com/hook', method: 'POST', headers: {} }
    case 'invoke_macro':
      return { type, shortcut: '' }
    case 'send_slack_alert':
      return { type, channel: '#support', text: 'Attention needed on {{conversation.id}}' }
    case 'create_issue':
      return {
        type,
        provider: 'github',
        title: 'Customer issue: {{conversation.subject}}',
        bodyTemplate: ''
      }
  }
}

export function describeWorkflowAction(action: WorkflowAction): string {
  switch (action.type) {
    case 'assign_agent':
      return action.agentEmail || action.agentId || i18n._(msg`Choose agent`)
    case 'assign_team':
      return `${action.teamSlug || action.teamId || i18n._(msg`Choose team`)}${action.strategy && action.strategy !== 'manual' ? ` (${action.strategy})` : ''}`
    case 'add_tags':
    case 'remove_tags':
      return action.tags.join(', ')
    case 'set_priority':
      return action.priority
    case 'set_status':
      return action.status === 'snoozed' && action.snoozeMinutes
        ? `${action.status} (${action.snoozeMinutes}m)`
        : action.status
    case 'reply_template':
      return `${action.visibility === 'internal' ? '[Note] ' : ''}${action.bodyMarkdown.slice(0, 70)}`
    case 'send_webhook':
      return `${action.method} ${action.url}`
    case 'invoke_macro':
      return action.shortcut || action.macroId || i18n._(msg`Choose macro`)
    case 'send_slack_alert':
      return `${action.channel}: ${action.text.slice(0, 50)}`
    case 'create_issue':
      return `${action.provider}: ${action.title}`
    case 'trigger_ai_agent':
      return i18n._(msg`Run the configured AI agent`)
  }
}

function parseTags(value: string) {
  return value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)
}

export interface WorkflowActionEditorProps {
  action: WorkflowAction
  onChange: (action: WorkflowAction) => void
  members?: WorkspaceMemberSummaryDto[]
  teams?: TeamSummary[]
  macros?: MacroDto[]
  labels?: WorkspaceLabelDto[]
}

/**
 * Workspace-aware editor for any WorkflowAction discriminated union variant,
 * populating real workspace members, teams, labels, and macros as pickers.
 */
export function WorkflowActionEditor({
  action,
  onChange,
  members = [],
  teams = [],
  macros = [],
  labels = []
}: WorkflowActionEditorProps) {
  const { t } = useLingui()
  const update = (patch: Record<string, unknown>) =>
    onChange({ ...action, ...patch } as WorkflowAction)

  return (
    <div className="space-y-2">
      <Select
        aria-label={t`Action type`}
        value={action.type}
        onChange={(e) => onChange(createDefaultWorkflowAction(e.target.value as never))}
        className="h-8 text-xs"
      >
        {WORKFLOW_ACTION_TYPES.map((type) => (
          <option key={type} value={type}>
            {t(ACTION_TYPE_LABELS[type])}
          </option>
        ))}
      </Select>

      {(action.type === 'add_tags' || action.type === 'remove_tags') && (
        <div className="space-y-1.5">
          <Input
            value={action.tags.join(', ')}
            onChange={(e) => update({ tags: parseTags(e.target.value) })}
            placeholder="vip, escalation"
            className="h-8 text-xs"
          />
          {labels.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {labels.slice(0, 8).map((label) => {
                const selected = action.tags.includes(label.slug)
                return (
                  <button
                    key={label.id}
                    type="button"
                    onClick={() => {
                      const next = selected
                        ? action.tags.filter((item) => item !== label.slug)
                        : [...action.tags, label.slug]
                      if (next.length > 0) update({ tags: next })
                    }}
                    className={`cursor-pointer rounded-md border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                      selected
                        ? 'border-primary bg-primary/15 text-foreground'
                        : 'border-border/80 bg-background text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {label.slug}
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>
      )}

      {action.type === 'assign_agent' && (
        <div className="space-y-1.5">
          {members.length > 0 ? (
            <Select
              aria-label={t`Select workspace agent`}
              value={action.agentEmail ?? ''}
              onChange={(e) => update({ agentEmail: e.target.value, agentId: undefined })}
              className="h-8 text-xs"
            >
              <option value="">{t`Choose a teammate...`}</option>
              {members.map((member) => (
                <option key={member.userId} value={member.email}>
                  {member.name} ({member.email})
                </option>
              ))}
            </Select>
          ) : null}
          <Input
            value={action.agentEmail ?? ''}
            onChange={(e) => update({ agentEmail: e.target.value, agentId: undefined })}
            placeholder="agent@example.com"
            className="h-8 text-xs"
          />
        </div>
      )}

      {action.type === 'assign_team' && (
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {teams.length > 0 ? (
            <Select
              aria-label={t`Select team`}
              value={action.teamSlug ?? ''}
              onChange={(e) => update({ teamSlug: e.target.value, teamId: undefined })}
              className="h-8 text-xs"
            >
              <option value="">{t`Choose a team...`}</option>
              {teams.map((team) => (
                <option key={team.id} value={team.slug}>
                  {team.name} ({team.slug})
                </option>
              ))}
            </Select>
          ) : (
            <Input
              value={action.teamSlug ?? ''}
              onChange={(e) => update({ teamSlug: e.target.value, teamId: undefined })}
              placeholder="support-team"
              className="h-8 text-xs"
            />
          )}
          <Select
            aria-label={t`Team routing strategy`}
            value={action.strategy ?? 'manual'}
            onChange={(e) => update({ strategy: e.target.value })}
            className="h-8 text-xs"
          >
            <option value="manual">{t`Manual queue`}</option>
            <option value="round_robin">{t`Round robin (Scale+)`}</option>
            <option value="load_balanced">{t`Load balanced (Scale+)`}</option>
          </Select>
        </div>
      )}

      {action.type === 'set_priority' && (
        <Select
          aria-label={t`Target priority`}
          value={action.priority}
          onChange={(e) => update({ priority: e.target.value })}
          className="h-8 text-xs capitalize"
        >
          {CONVERSATION_PRIORITY_VALUES.map((priority) => (
            <option key={priority} value={priority}>
              {priority}
            </option>
          ))}
        </Select>
      )}

      {action.type === 'set_status' && (
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          <Select
            aria-label={t`Target status`}
            value={action.status}
            onChange={(e) =>
              update({
                status: e.target.value,
                snoozeMinutes:
                  e.target.value === 'snoozed' ? (action.snoozeMinutes ?? 60) : undefined
              })
            }
            className="h-8 text-xs"
          >
            {CONVERSATION_STATUS_VALUES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </Select>
          {action.status === 'snoozed' ? (
            <Input
              type="number"
              min={1}
              max={43200}
              aria-label={t`Snooze duration in minutes`}
              value={action.snoozeMinutes ?? 60}
              onChange={(e) => update({ snoozeMinutes: Math.max(1, Number(e.target.value) || 60) })}
              placeholder={t`Minutes (e.g. 60)`}
              className="h-8 text-xs"
            />
          ) : null}
        </div>
      )}

      {action.type === 'reply_template' && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-md border border-border bg-background p-0.5">
              {(['public', 'internal'] as const).map((vis) => (
                <button
                  key={vis}
                  type="button"
                  onClick={() => update({ visibility: vis })}
                  className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    action.visibility === vis
                      ? vis === 'internal'
                        ? 'bg-warning/20 text-warning'
                        : 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {vis === 'public' ? (
                    <Trans comment="Reply visibility option sent to the customer">
                      Public Reply
                    </Trans>
                  ) : (
                    <Trans comment="Reply visibility option visible only to teammates">
                      Internal Note
                    </Trans>
                  )}
                </button>
              ))}
            </div>
          </div>
          <Textarea
            value={action.bodyMarkdown}
            onChange={(e) => update({ bodyMarkdown: e.target.value })}
            className="min-h-20 text-xs"
          />
          <div className="flex flex-wrap gap-1">
            {TEMPLATE_VARIABLES.map((token) => (
              <button
                key={token}
                type="button"
                onClick={() => update({ bodyMarkdown: `${action.bodyMarkdown}${token}` })}
                className="cursor-pointer rounded border border-border/70 bg-background px-1.5 py-0.5 font-mono text-[10px] text-subtle-foreground transition-colors hover:border-primary/40 hover:text-foreground"
              >
                {token}
              </button>
            ))}
          </div>
        </div>
      )}

      {action.type === 'send_webhook' && (
        <div className="space-y-1.5">
          <div className="flex gap-1.5">
            <Select
              aria-label={t`HTTP method`}
              value={action.method}
              onChange={(e) => update({ method: e.target.value })}
              className="h-8 w-24 shrink-0 font-mono text-xs"
            >
              <option value="POST">POST</option>
              <option value="PUT">PUT</option>
              <option value="PATCH">PATCH</option>
            </Select>
            <Input
              value={action.url}
              onChange={(e) => update({ url: e.target.value })}
              placeholder="https://example.com/hook"
              className="h-8 flex-1 font-mono text-xs"
            />
          </div>
          <Textarea
            mono
            value={action.bodyTemplate ?? ''}
            onChange={(e) => update({ bodyTemplate: e.target.value || undefined })}
            placeholder='{"conversationId": "{{conversation.id}}", "priority": "{{conversation.priority}}"}'
            className="min-h-14 text-[11px]"
          />
        </div>
      )}

      {action.type === 'invoke_macro' && (
        <div className="space-y-1.5">
          {macros.length > 0 ? (
            <Select
              aria-label={t`Select macro`}
              value={action.macroId ?? ''}
              onChange={(e) => {
                const selected = macros.find((m) => m.id === e.target.value)
                update({
                  macroId: selected?.id || undefined,
                  shortcut: selected?.shortcut ?? undefined
                })
              }}
              className="h-8 text-xs"
            >
              <option value="">{t`Choose a macro...`}</option>
              {macros.map((macro) => (
                <option key={macro.id} value={macro.id}>
                  {macro.title}
                  {macro.shortcut ? ` (/${macro.shortcut})` : ''}
                </option>
              ))}
            </Select>
          ) : (
            <Input
              value={action.shortcut ?? ''}
              onChange={(e) => update({ shortcut: e.target.value })}
              placeholder="macro-shortcut"
              className="h-8 text-xs"
            />
          )}
        </div>
      )}

      {action.type === 'send_slack_alert' && (
        <div className="space-y-1.5">
          <Input
            value={action.channel}
            onChange={(e) => update({ channel: e.target.value })}
            placeholder="#engineering"
            className="h-8 text-xs"
          />
          <Textarea
            value={action.text}
            onChange={(e) => update({ text: e.target.value })}
            placeholder={t({
              message: `Slack message (supports ${SLACK_TEMPLATE_HINT})`,
              comment:
                'Placeholder for Slack alert message body; SLACK_TEMPLATE_HINT lists template tokens'
            })}
            className="min-h-16 text-xs"
          />
        </div>
      )}

      {action.type === 'create_issue' && (
        <div className="space-y-1.5">
          <Select
            aria-label={t`Issue tracker provider`}
            value={action.provider}
            onChange={(e) => update({ provider: e.target.value })}
            className="h-8 text-xs"
          >
            <option value="github">GitHub</option>
            <option value="linear">Linear</option>
          </Select>
          <Input
            value={action.title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder={t`Issue title`}
            className="h-8 text-xs"
          />
          <Textarea
            value={action.bodyTemplate ?? ''}
            onChange={(e) => update({ bodyTemplate: e.target.value })}
            placeholder={t`Optional issue description template`}
            className="min-h-14 text-xs"
          />
        </div>
      )}
    </div>
  )
}
