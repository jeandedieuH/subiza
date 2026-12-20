/* biome-ignore-all lint/suspicious/noExplicitAny: The visual builder edits a discriminated workflow union through localized draft mutations. */
import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type { WorkflowAction, WorkflowDefinition, WorkflowTrigger } from '@subiza/shared'
import {
  CONVERSATION_PRIORITY_VALUES,
  CONVERSATION_STATUS_VALUES,
  WORKFLOW_TRIGGER_VALUES,
  workflowDefinitionSchema
} from '@subiza/shared'
import { Code2, GitBranch, Play, Plus, Trash2, Workflow } from 'lucide-react'
import { useMemo, useState } from 'react'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { i18n } from '@/i18n'
import { saveWorkflow, updateWorkflow, validateWorkflow } from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

const triggerLabels: Record<WorkflowTrigger, MessageDescriptor> = {
  'conversation.created': msg({
    message: 'Conversation created',
    comment: 'Workflow trigger option label'
  }),
  'timeline_event.created': msg({
    message: 'Timeline event created',
    comment: 'Workflow trigger option label'
  }),
  'form.submitted': msg({
    message: 'Interactive form submitted',
    comment: 'Workflow trigger option label'
  }),
  'conversation.status_changed': msg({
    message: 'Status changed',
    comment: 'Workflow trigger option label'
  }),
  'ai.escalated': msg({ message: 'AI escalated', comment: 'Workflow trigger option label' }),
  'sla.warning': msg({ message: 'SLA warning', comment: 'Workflow trigger option label' }),
  'sla.breached': msg({ message: 'SLA breached', comment: 'Workflow trigger option label' }),
  manual_macro: msg({ message: 'Manual macro', comment: 'Workflow trigger option label' })
}

const actionTypes = [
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

const defaultDefinition: WorkflowDefinition = {
  version: 1,
  name: 'New workflow',
  enabled: true,
  trigger: 'conversation.created',
  conditions: undefined,
  actions: [{ type: 'add_tags', tags: ['vip'] }],
  branches: []
}

function createAction(type: (typeof actionTypes)[number]): WorkflowAction {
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
        bodyMarkdown: 'Thanks for reaching out — we are investigating.',
        visibility: 'public'
      }
    case 'trigger_ai_agent':
      return { type }
    case 'send_webhook':
      return { type, url: 'https://example.com/hook', method: 'POST', headers: {} }
    case 'invoke_macro':
      return { type, shortcut: '' }
    case 'send_slack_alert':
      return { type, channel: '#support', text: 'A workflow requires attention' }
    case 'create_issue':
      return { type, provider: 'github', title: 'Customer issue', bodyTemplate: '' }
  }
}

function parseTags(value: string) {
  return value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)
}

function actionSummary(action: WorkflowAction) {
  switch (action.type) {
    case 'assign_agent':
      return action.agentEmail || action.agentId || i18n._(msg`Choose agent`)
    case 'assign_team':
      return action.teamSlug || action.teamId || i18n._(msg`Choose team`)
    case 'add_tags':
    case 'remove_tags':
      return action.tags.join(', ')
    case 'set_priority':
      return action.priority
    case 'set_status':
      return action.status
    case 'reply_template':
      return action.bodyMarkdown.slice(0, 70)
    case 'send_webhook':
      return action.url
    case 'invoke_macro':
      return action.shortcut || action.macroId || i18n._(msg`Choose macro`)
    case 'send_slack_alert':
      return `${action.channel}: ${action.text}`
    case 'create_issue':
      return `${action.provider}: ${action.title}`
    case 'trigger_ai_agent':
      return i18n._(msg`Run the configured AI agent`)
  }
}

function NodeCard({
  tone,
  title,
  children,
  onDelete
}: {
  tone: 'trigger' | 'condition' | 'action' | 'branch'
  title: string
  children: React.ReactNode
  onDelete?: (() => void) | undefined
}) {
  const toneClass = {
    trigger: 'border-primary/45 bg-primary-subtle/35',
    condition: 'border-warning/45 bg-warning-subtle/35',
    action: 'border-border/80 bg-card',
    branch: 'border-info/35 bg-info-subtle/25'
  }[tone]
  return (
    <div className={cn('rounded-xl border p-3.5 shadow-sm surface-elevated', toneClass)}>
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <p className="type-caption font-semibold uppercase tracking-wider text-foreground/90">
          {title}
        </p>
        {onDelete ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-subtle-foreground hover:text-destructive"
            onClick={onDelete}
          >
            <Trash2 className="h-3 w-3" />
          </Button>
        ) : null}
      </div>
      {children}
    </div>
  )
}

function Connector({ label }: { label?: string }) {
  return (
    <div className="relative flex h-8 items-center justify-center">
      <div className="h-full w-px bg-border" />
      {label ? (
        <span className="absolute rounded-full border border-border/80 bg-background px-2 py-0.5 font-mono text-[10px] text-subtle-foreground">
          {label}
        </span>
      ) : null}
    </div>
  )
}

function ActionEditor({
  action,
  onChange
}: {
  action: WorkflowAction
  onChange: (action: WorkflowAction) => void
}) {
  const { t } = useLingui()
  const update = (patch: Record<string, unknown>) =>
    onChange({ ...action, ...patch } as WorkflowAction)
  return (
    <div className="space-y-2">
      <Select
        value={action.type}
        onChange={(e) => onChange(createAction(e.target.value as never))}
        className="h-8"
      >
        {actionTypes.map((type) => (
          <option key={type} value={type}>
            {type.replaceAll('_', ' ')}
          </option>
        ))}
      </Select>
      {(action.type === 'add_tags' || action.type === 'remove_tags') && (
        <Input
          value={action.tags.join(', ')}
          onChange={(e) => update({ tags: parseTags(e.target.value) })}
          placeholder="vip, escalation"
          className="h-8 text-xs"
        />
      )}
      {action.type === 'assign_agent' && (
        <Input
          value={action.agentEmail ?? ''}
          onChange={(e) => update({ agentEmail: e.target.value })}
          placeholder="agent@example.com"
          className="h-8 text-xs"
        />
      )}
      {action.type === 'assign_team' && (
        <div className="grid grid-cols-2 gap-1.5">
          <Input
            value={action.teamSlug ?? ''}
            onChange={(e) => update({ teamSlug: e.target.value })}
            placeholder="support-team"
            className="h-8 text-xs"
          />
          <Select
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
          value={action.priority}
          onChange={(e) => update({ priority: e.target.value })}
          className="h-8"
        >
          {CONVERSATION_PRIORITY_VALUES.map((priority) => (
            <option key={priority} value={priority}>
              {priority}
            </option>
          ))}
        </Select>
      )}
      {action.type === 'set_status' && (
        <Select
          value={action.status}
          onChange={(e) => update({ status: e.target.value })}
          className="h-8"
        >
          {CONVERSATION_STATUS_VALUES.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </Select>
      )}
      {action.type === 'reply_template' && (
        <Textarea
          value={action.bodyMarkdown}
          onChange={(e) => update({ bodyMarkdown: e.target.value })}
          className="min-h-20"
        />
      )}
      {action.type === 'send_webhook' && (
        <Input
          value={action.url}
          onChange={(e) => update({ url: e.target.value })}
          placeholder="https://example.com/hook"
          className="h-8 font-mono text-xs"
        />
      )}
      {action.type === 'invoke_macro' && (
        <Input
          value={action.shortcut ?? ''}
          onChange={(e) => update({ shortcut: e.target.value })}
          placeholder="macro-shortcut"
          className="h-8 text-xs"
        />
      )}
      {action.type === 'send_slack_alert' && (
        <>
          <Input
            value={action.channel}
            onChange={(e) => update({ channel: e.target.value })}
            placeholder="#engineering"
            className="h-8 text-xs"
          />
          <Textarea
            value={action.text}
            onChange={(e) => update({ text: e.target.value })}
            className="min-h-16"
          />
        </>
      )}
      {action.type === 'create_issue' && (
        <>
          <Select
            value={action.provider}
            onChange={(e) => update({ provider: e.target.value })}
            className="h-8"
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
        </>
      )}
    </div>
  )
}

export function WorkflowBuilder({
  workspaceId,
  workflows,
  onSaved
}: {
  workspaceId: string
  workflows?: Array<{ id: string; name: string; yamlSource: string }>
  onSaved: () => void
}) {
  const { t } = useLingui()
  const [definition, setDefinition] = useState<WorkflowDefinition>(defaultDefinition)
  const [yamlMode, setYamlMode] = useState(false)
  const [validation, setValidation] = useState<{ valid: boolean; errors: string[] } | null>(null)
  const [editingWorkflowId, setEditingWorkflowId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const yamlSource = useMemo(
    () => stringifyYaml(definition, { indent: 2, lineWidth: 100 }),
    [definition]
  )
  const [yamlDraft, setYamlDraft] = useState(yamlSource)

  function resetBuilder() {
    setEditingWorkflowId(null)
    setDefinition(defaultDefinition)
    setValidation(null)
  }

  function loadWorkflow(workflowId: string) {
    const workflow = workflows?.find((item) => item.id === workflowId)
    if (!workflow) return
    try {
      const parsed = workflowDefinitionSchema.parse(parseYaml(workflow.yamlSource))
      setEditingWorkflowId(workflow.id)
      setDefinition(parsed)
      setValidation(null)
      setNotice(
        t({
          message: `Editing ${workflow.name}`,
          comment: 'Status notice when loading a workflow into the builder'
        })
      )
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    }
  }

  function updateDefinition(patch: Partial<WorkflowDefinition>) {
    setDefinition((current) => ({ ...current, ...patch }))
  }

  function updateAction(index: number, action: WorkflowAction) {
    setDefinition((current) => ({
      ...current,
      actions: current.actions.map((item, itemIndex) => (itemIndex === index ? action : item))
    }))
  }

  function updateBranchAction(branchIndex: number, actionIndex: number, action: WorkflowAction) {
    setDefinition((current) => ({
      ...current,
      branches: current.branches.map((branch, index) =>
        index === branchIndex
          ? {
              ...branch,
              actions: branch.actions.map((item, index2) =>
                index2 === actionIndex ? action : item
              )
            }
          : branch
      )
    }))
  }

  function syncYamlEditor() {
    setYamlDraft(yamlSource)
    setYamlMode((value) => !value)
  }

  function applyYamlDraft() {
    try {
      const parsed = workflowDefinitionSchema.parse(parseYaml(yamlDraft))
      setDefinition(parsed)
      setNotice(t`YAML imported into the visual builder`)
      toast.success(t`YAML imported into builder`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setNotice(message)
      toast.error(t`Invalid YAML`, message)
    }
  }

  async function validate() {
    const result = await validateWorkflow(workspaceId, yamlSource)
    setValidation({ valid: result.valid, errors: result.errors })
    return result.valid
  }

  async function save() {
    try {
      if (!(await validate())) {
        toast.error(t`Workflow validation failed`)
        return
      }
      const result = editingWorkflowId
        ? await updateWorkflow(workspaceId, editingWorkflowId, yamlSource)
        : await saveWorkflow(workspaceId, yamlSource)
      // Keep subsequent saves versioned updates instead of accidentally creating duplicates.
      if (!editingWorkflowId && result.workflow?.id) setEditingWorkflowId(result.workflow.id)
      const label = editingWorkflowId ? t`Workflow updated` : t`Workflow saved`
      setNotice(label)
      toast.success(label, definition.name)
      onSaved()
    } catch (err) {
      const message = err instanceof Error ? err.message : t`Failed to save workflow`
      setNotice(message)
      toast.error(t`Failed to save workflow`, message)
    }
  }

  const conditionLeaf =
    definition.conditions && 'field' in definition.conditions ? definition.conditions : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="w-56">
            <Select
              value={editingWorkflowId ?? ''}
              onChange={(e) => (e.target.value ? loadWorkflow(e.target.value) : resetBuilder())}
              className="h-8"
            >
              <option value="">{t`New workflow`}</option>
              {workflows?.map((workflow) => (
                <option key={workflow.id} value={workflow.id}>
                  {t({
                    message: `Edit: ${workflow.name}`,
                    comment: 'Select option to load an existing workflow for editing'
                  })}
                </option>
              ))}
            </Select>
          </div>
          {editingWorkflowId ? (
            <Badge pill>
              <Trans>Versioned update</Trans>
            </Badge>
          ) : null}
        </div>

        <Button type="button" variant="secondary" size="xs" onClick={syncYamlEditor}>
          {yamlMode ? <Workflow className="h-3 w-3" /> : <Code2 className="h-3 w-3" />}
          {yamlMode ? <Trans>Visual editor</Trans> : <Trans>YAML editor</Trans>}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/80 bg-background/60 p-3">
        <div className="min-w-[200px] flex-1">
          <Input
            id="workflow-name"
            aria-label={t`Workflow name`}
            value={definition.name}
            onChange={(e) => updateDefinition({ name: e.target.value })}
            placeholder={t`Workflow name`}
            className="h-8"
          />
        </div>
        <div className="flex items-center gap-2">
          <Switch
            aria-label={t`Workflow enabled`}
            checked={definition.enabled}
            onCheckedChange={(checked) => updateDefinition({ enabled: checked })}
          />
          <span className="text-xs text-muted-foreground">
            <Trans comment="Toggle label indicating whether the workflow is active">Enabled</Trans>
          </span>
        </div>
      </div>

      {yamlMode ? (
        <div className="space-y-3">
          <Textarea
            mono
            value={yamlDraft}
            onChange={(e) => setYamlDraft(e.target.value)}
            className="min-h-80"
          />
          <Button type="button" variant="secondary" size="sm" onClick={applyYamlDraft}>
            <Trans>Import YAML into visual builder</Trans>
          </Button>
        </div>
      ) : (
        <div className="surface-grid overflow-x-auto rounded-xl border border-border/80 bg-muted/25 p-5">
          <div className="mx-auto flex min-w-[680px] max-w-4xl flex-col items-center">
            <div className="w-80">
              <NodeCard
                tone="trigger"
                title={t({
                  message: 'Trigger',
                  comment: 'Workflow builder node card title for the event trigger'
                })}
              >
                <Select
                  value={definition.trigger}
                  onChange={(e) => updateDefinition({ trigger: e.target.value as WorkflowTrigger })}
                  className="h-8"
                >
                  {WORKFLOW_TRIGGER_VALUES.map((trigger) => (
                    <option key={trigger} value={trigger}>
                      {t(triggerLabels[trigger])}
                    </option>
                  ))}
                </Select>
              </NodeCard>
            </div>
            <Connector
              label={t({
                message: 'when',
                comment: 'Connector badge between trigger and entry condition nodes'
              })}
            />
            <div className="w-80">
              <NodeCard
                tone="condition"
                title={t`Entry condition`}
                onDelete={
                  conditionLeaf ? () => updateDefinition({ conditions: undefined }) : undefined
                }
              >
                {conditionLeaf ? (
                  <div className="grid grid-cols-3 gap-1.5">
                    <Input
                      value={conditionLeaf.field}
                      onChange={(e) =>
                        updateDefinition({
                          conditions: { ...conditionLeaf, field: e.target.value }
                        })
                      }
                      className="h-8 font-mono text-xs"
                    />
                    <Select
                      value={conditionLeaf.op}
                      onChange={(e) =>
                        updateDefinition({
                          conditions: { ...conditionLeaf, op: e.target.value as never }
                        })
                      }
                      className="h-8 px-1.5"
                    >
                      {[
                        'equals',
                        'not_equals',
                        'contains',
                        'not_contains',
                        'exists',
                        'not_exists',
                        'in',
                        'not_in',
                        'gt',
                        'gte',
                        'lt',
                        'lte',
                        'matches',
                        'ai_detects',
                        'ai_not_detects'
                      ].map((op) => (
                        <option key={op} value={op}>
                          {op}
                        </option>
                      ))}
                    </Select>
                    <Input
                      value={String(conditionLeaf.value ?? '')}
                      onChange={(e) =>
                        updateDefinition({
                          conditions: { ...conditionLeaf, value: e.target.value }
                        })
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() =>
                      updateDefinition({
                        conditions: {
                          field: 'conversation.priority',
                          op: 'equals',
                          value: 'urgent'
                        }
                      })
                    }
                  >
                    <Plus className="h-3 w-3" />
                    <Trans>Add condition</Trans>
                  </Button>
                )}
              </NodeCard>
            </div>
            <Connector
              label={t({
                message: 'then',
                comment: 'Connector badge between condition and action nodes'
              })}
            />

            <div className="grid w-full grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">
                    <Trans>Default path</Trans>
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() =>
                      setDefinition((current) => ({
                        ...current,
                        actions: [...current.actions, createAction('add_tags')]
                      }))
                    }
                  >
                    <Plus className="h-3 w-3" />
                    <Trans comment="Button that adds an action step to the workflow default path">
                      Action
                    </Trans>
                  </Button>
                </div>
                {definition.actions.map((action, index) => (
                  <NodeCard
                    // biome-ignore lint/suspicious/noArrayIndexKey: Draft actions are append/delete-only and have no stable server id before persistence.
                    key={`${action.type}-${index}`}
                    tone="action"
                    title={action.type.replaceAll('_', ' ')}
                    onDelete={() =>
                      setDefinition((current) => ({
                        ...current,
                        actions: current.actions.filter((_, i) => i !== index)
                      }))
                    }
                  >
                    <ActionEditor action={action} onChange={(next) => updateAction(index, next)} />
                    <p className="mt-2 truncate font-mono type-micro text-subtle-foreground">
                      {actionSummary(action)}
                    </p>
                  </NodeCard>
                ))}
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <GitBranch className="h-3.5 w-3.5 text-primary-text" />
                    <Trans comment="Heading for conditional branches in the workflow builder">
                      Branches
                    </Trans>
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() =>
                      setDefinition((current) => ({
                        ...current,
                        branches: [
                          ...current.branches,
                          {
                            name: `Branch ${current.branches.length + 1}`,
                            conditions: {
                              field: 'conversation.channel',
                              op: 'equals',
                              value: 'slack'
                            },
                            actions: [createAction('send_slack_alert')]
                          }
                        ]
                      }))
                    }
                  >
                    <Plus className="h-3 w-3" />
                    <Trans comment="Button that adds a conditional branch to the workflow">
                      Branch
                    </Trans>
                  </Button>
                </div>
                {definition.branches.map((branch, branchIndex) => (
                  <NodeCard
                    // biome-ignore lint/suspicious/noArrayIndexKey: Draft branches are append/delete-only and have no stable server id before persistence.
                    key={`${branch.name}-${branchIndex}`}
                    tone="branch"
                    title={branch.name}
                    onDelete={() =>
                      setDefinition((current) => ({
                        ...current,
                        branches: current.branches.filter((_, i) => i !== branchIndex)
                      }))
                    }
                  >
                    <Input
                      value={branch.name}
                      onChange={(e) =>
                        setDefinition((current) => ({
                          ...current,
                          branches: current.branches.map((item, i) =>
                            i === branchIndex ? { ...item, name: e.target.value } : item
                          )
                        }))
                      }
                      className="mb-2 h-8 text-xs"
                    />
                    {'field' in branch.conditions ? (
                      <div className="mb-2 grid grid-cols-3 gap-1">
                        <Input
                          value={branch.conditions.field}
                          onChange={(e) =>
                            setDefinition((current) => ({
                              ...current,
                              branches: current.branches.map((item, i) =>
                                i === branchIndex
                                  ? {
                                      ...item,
                                      conditions: {
                                        ...(item.conditions as any),
                                        field: e.target.value
                                      }
                                    }
                                  : item
                              )
                            }))
                          }
                          className="h-7 font-mono text-[10px]"
                        />
                        <Select
                          value={branch.conditions.op}
                          onChange={(e) =>
                            setDefinition((current) => ({
                              ...current,
                              branches: current.branches.map((item, i) =>
                                i === branchIndex
                                  ? {
                                      ...item,
                                      conditions: {
                                        ...(item.conditions as any),
                                        op: e.target.value
                                      }
                                    }
                                  : item
                              )
                            }))
                          }
                          className="h-7 text-[10px]"
                        >
                          {[
                            'equals',
                            'not_equals',
                            'contains',
                            'not_contains',
                            'exists',
                            'not_exists',
                            'in',
                            'not_in',
                            'gt',
                            'gte',
                            'lt',
                            'lte',
                            'matches',
                            'ai_detects',
                            'ai_not_detects'
                          ].map((op) => (
                            <option key={op} value={op}>
                              {op}
                            </option>
                          ))}
                        </Select>
                        <Input
                          value={String(branch.conditions.value ?? '')}
                          onChange={(e) =>
                            setDefinition((current) => ({
                              ...current,
                              branches: current.branches.map((item, i) =>
                                i === branchIndex
                                  ? {
                                      ...item,
                                      conditions: {
                                        ...(item.conditions as any),
                                        value: e.target.value
                                      }
                                    }
                                  : item
                              )
                            }))
                          }
                          className="h-7 text-[10px]"
                        />
                      </div>
                    ) : (
                      <Badge>
                        <Trans>Nested branch conditions — edit in YAML</Trans>
                      </Badge>
                    )}
                    {branch.actions.map((action, actionIndex) => (
                      <div
                        // biome-ignore lint/suspicious/noArrayIndexKey: Branch draft actions are append/delete-only and have no stable server id before persistence.
                        key={`${action.type}-${actionIndex}`}
                        className="mb-2 rounded-lg border border-border/80 bg-background/70 p-2"
                      >
                        <ActionEditor
                          action={action}
                          onChange={(next) => updateBranchAction(branchIndex, actionIndex, next)}
                        />
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() =>
                        setDefinition((current) => ({
                          ...current,
                          branches: current.branches.map((item, i) =>
                            i === branchIndex
                              ? {
                                  ...item,
                                  actions: [...item.actions, createAction('reply_template')]
                                }
                              : item
                          )
                        }))
                      }
                    >
                      <Plus className="h-3 w-3" />
                      <Trans>Branch action</Trans>
                    </Button>
                  </NodeCard>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <Button type="button" variant="secondary" size="sm" onClick={() => void validate()}>
          <Trans comment="Button that validates the workflow YAML definition">Validate</Trans>
        </Button>
        <Button type="button" size="sm" onClick={() => void save()}>
          <Play className="h-3 w-3" />
          <Trans>Save workflow</Trans>
        </Button>
        {validation ? (
          <Badge dot pill tone={validation.valid ? 'success' : 'destructive'}>
            {validation.valid ? (
              <Trans comment="Workflow validation status badge">Valid</Trans>
            ) : (
              <Trans comment="Workflow validation status badge">Invalid</Trans>
            )}
          </Badge>
        ) : null}
        {notice ? <span className="text-xs text-subtle-foreground">{notice}</span> : null}
      </div>
      {validation?.errors.length ? (
        <pre className="rounded-lg border border-destructive/30 bg-destructive-subtle/40 p-3 font-mono text-xs text-destructive">
          {validation.errors.join('\n')}
        </pre>
      ) : null}
    </div>
  )
}
