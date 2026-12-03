/* biome-ignore-all lint/suspicious/noExplicitAny: The visual builder edits a discriminated workflow union through localized draft mutations. */
import type { WorkflowAction, WorkflowDefinition, WorkflowTrigger } from '@subiza/shared'
import {
  CONVERSATION_PRIORITY_VALUES,
  CONVERSATION_STATUS_VALUES,
  WORKFLOW_TRIGGER_VALUES,
  workflowDefinitionSchema
} from '@subiza/shared'
import { GitBranch, Play, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { saveWorkflow, updateWorkflow, validateWorkflow } from '@/lib/api'

const triggerLabels: Record<WorkflowTrigger, string> = {
  'conversation.created': 'Conversation created',
  'timeline_event.created': 'Timeline event created',
  'conversation.status_changed': 'Status changed',
  'ai.escalated': 'AI escalated',
  'sla.warning': 'SLA warning',
  'sla.breached': 'SLA breached',
  manual_macro: 'Manual macro'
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
      return action.agentEmail || action.agentId || 'Choose agent'
    case 'assign_team':
      return action.teamSlug || action.teamId || 'Choose team'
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
      return action.shortcut || action.macroId || 'Choose macro'
    case 'send_slack_alert':
      return `${action.channel}: ${action.text}`
    case 'create_issue':
      return `${action.provider}: ${action.title}`
    case 'trigger_ai_agent':
      return 'Run the configured AI agent'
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
    trigger: 'border-primary/50 bg-primary/5',
    condition: 'border-warning/50 bg-warning/5',
    action: 'border-border bg-card',
    branch: 'border-accent bg-accent/30'
  }[tone]
  return (
    <div className={`rounded-lg border p-3 shadow-sm ${toneClass}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-semibold">{title}</p>
        {onDelete ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 w-6 p-0"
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
    <div className="flex h-8 items-center justify-center">
      <div className="h-full w-px bg-border" />
      {label ? (
        <span className="absolute rounded bg-background px-1 font-mono text-[10px] text-subtle-foreground">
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
  const update = (patch: Record<string, unknown>) =>
    onChange({ ...action, ...patch } as WorkflowAction)
  return (
    <div className="space-y-2">
      <select
        value={action.type}
        onChange={(e) => onChange(createAction(e.target.value as never))}
        className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
      >
        {actionTypes.map((type) => (
          <option key={type} value={type}>
            {type.replaceAll('_', ' ')}
          </option>
        ))}
      </select>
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
        <Input
          value={action.teamSlug ?? ''}
          onChange={(e) => update({ teamSlug: e.target.value })}
          placeholder="support-team"
          className="h-8 text-xs"
        />
      )}
      {action.type === 'set_priority' && (
        <select
          value={action.priority}
          onChange={(e) => update({ priority: e.target.value })}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {CONVERSATION_PRIORITY_VALUES.map((priority) => (
            <option key={priority} value={priority}>
              {priority}
            </option>
          ))}
        </select>
      )}
      {action.type === 'set_status' && (
        <select
          value={action.status}
          onChange={(e) => update({ status: e.target.value })}
          className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
        >
          {CONVERSATION_STATUS_VALUES.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
      )}
      {action.type === 'reply_template' && (
        <textarea
          value={action.bodyMarkdown}
          onChange={(e) => update({ bodyMarkdown: e.target.value })}
          className="min-h-20 w-full rounded-md border border-border bg-background p-2 text-xs"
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
          <textarea
            value={action.text}
            onChange={(e) => update({ text: e.target.value })}
            className="min-h-16 w-full rounded-md border border-border bg-background p-2 text-xs"
          />
        </>
      )}
      {action.type === 'create_issue' && (
        <>
          <select
            value={action.provider}
            onChange={(e) => update({ provider: e.target.value })}
            className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
          >
            <option value="github">GitHub</option>
            <option value="linear">Linear</option>
          </select>
          <Input
            value={action.title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder="Issue title"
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
      setNotice(`Editing ${workflow.name}`)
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
      setNotice('YAML imported into the visual builder')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    }
  }

  async function validate() {
    const result = await validateWorkflow(workspaceId, yamlSource)
    setValidation({ valid: result.valid, errors: result.errors })
    return result.valid
  }

  async function save() {
    if (!(await validate())) return
    const result = editingWorkflowId
      ? await updateWorkflow(workspaceId, editingWorkflowId, yamlSource)
      : await saveWorkflow(workspaceId, yamlSource)
    // Keep subsequent saves versioned updates instead of accidentally creating duplicates.
    if (!editingWorkflowId && result.workflow?.id) setEditingWorkflowId(result.workflow.id)
    setNotice(editingWorkflowId ? 'Workflow updated' : 'Workflow saved')
    onSaved()
  }

  const conditionLeaf =
    definition.conditions && 'field' in definition.conditions ? definition.conditions : null

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <select
          value={editingWorkflowId ?? ''}
          onChange={(e) => (e.target.value ? loadWorkflow(e.target.value) : resetBuilder())}
          className="h-8 min-w-56 rounded-md border border-border bg-background px-2 text-xs"
        >
          <option value="">New workflow</option>
          {workflows?.map((workflow) => (
            <option key={workflow.id} value={workflow.id}>
              Edit: {workflow.name}
            </option>
          ))}
        </select>
        {editingWorkflowId ? <Badge tone="neutral">Versioned update</Badge> : null}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex-1 text-xs" htmlFor="workflow-name">
          <span className="mb-1 block text-subtle-foreground">Workflow name</span>
          <Input
            id="workflow-name"
            value={definition.name}
            onChange={(e) => updateDefinition({ name: e.target.value })}
            className="h-8"
          />
        </label>
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={definition.enabled}
            onChange={(e) => updateDefinition({ enabled: e.target.checked })}
          />
          Enabled
        </label>
        <Button type="button" variant="secondary" size="sm" onClick={syncYamlEditor}>
          {yamlMode ? 'Visual editor' : 'YAML editor'}
        </Button>
      </div>

      {yamlMode ? (
        <div className="space-y-2">
          <textarea
            value={yamlDraft}
            onChange={(e) => setYamlDraft(e.target.value)}
            className="min-h-96 w-full rounded-lg border border-border bg-background p-3 font-mono text-xs"
          />
          <Button type="button" variant="secondary" size="sm" onClick={applyYamlDraft}>
            Import YAML into visual builder
          </Button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-muted/30 p-4">
          <div className="mx-auto flex min-w-[720px] max-w-4xl flex-col items-center">
            <div className="w-80">
              <NodeCard tone="trigger" title="Trigger">
                <select
                  value={definition.trigger}
                  onChange={(e) => updateDefinition({ trigger: e.target.value as WorkflowTrigger })}
                  className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
                >
                  {WORKFLOW_TRIGGER_VALUES.map((trigger) => (
                    <option key={trigger} value={trigger}>
                      {triggerLabels[trigger]}
                    </option>
                  ))}
                </select>
              </NodeCard>
            </div>
            <Connector label="when" />
            <div className="w-80">
              <NodeCard
                tone="condition"
                title="Entry condition"
                onDelete={
                  conditionLeaf ? () => updateDefinition({ conditions: undefined }) : undefined
                }
              >
                {conditionLeaf ? (
                  <div className="grid grid-cols-3 gap-1">
                    <Input
                      value={conditionLeaf.field}
                      onChange={(e) =>
                        updateDefinition({
                          conditions: { ...conditionLeaf, field: e.target.value }
                        })
                      }
                      className="h-8 font-mono text-xs"
                    />
                    <select
                      value={conditionLeaf.op}
                      onChange={(e) =>
                        updateDefinition({
                          conditions: { ...conditionLeaf, op: e.target.value as never }
                        })
                      }
                      className="h-8 rounded-md border border-border bg-background px-1 text-xs"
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
                        'matches'
                      ].map((op) => (
                        <option key={op} value={op}>
                          {op}
                        </option>
                      ))}
                    </select>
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
                    size="sm"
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
                    <Plus className="mr-1 h-3 w-3" />
                    Add condition
                  </Button>
                )}
              </NodeCard>
            </div>
            <Connector label="then" />

            <div className="grid w-full grid-cols-1 gap-4 lg:grid-cols-[1fr_1fr]">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold">Default path</p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setDefinition((current) => ({
                        ...current,
                        actions: [...current.actions, createAction('add_tags')]
                      }))
                    }
                  >
                    <Plus className="h-3 w-3" />
                    Action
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
                    <p className="mt-2 truncate text-[10px] text-subtle-foreground">
                      {actionSummary(action)}
                    </p>
                  </NodeCard>
                ))}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1 text-xs font-semibold">
                    <GitBranch className="h-3 w-3" />
                    Branches
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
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
                    Branch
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
                        <Input value={branch.conditions.op} readOnly className="h-7 text-[10px]" />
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
                      <Badge>Nested branch conditions — edit in YAML</Badge>
                    )}
                    {branch.actions.map((action, actionIndex) => (
                      <div
                        // biome-ignore lint/suspicious/noArrayIndexKey: Branch draft actions are append/delete-only and have no stable server id before persistence.
                        key={`${action.type}-${actionIndex}`}
                        className="mb-2 rounded border border-border bg-background p-2"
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
                      size="sm"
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
                      Branch action
                    </Button>
                  </NodeCard>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => void validate()}>
          Validate
        </Button>
        <Button type="button" size="sm" onClick={() => void save()}>
          <Play className="mr-1 h-3 w-3" />
          Save workflow
        </Button>
        {validation ? (
          <Badge tone={validation.valid ? 'success' : 'destructive'}>
            {validation.valid ? 'Valid' : 'Invalid'}
          </Badge>
        ) : null}
      </div>
      {validation?.errors.length ? (
        <pre className="rounded bg-destructive/10 p-2 text-xs text-destructive">
          {validation.errors.join('\n')}
        </pre>
      ) : null}
      {notice ? <p className="text-xs text-subtle-foreground">{notice}</p> : null}
    </div>
  )
}
