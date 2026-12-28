import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type {
  MacroDto,
  TeamSummary,
  WorkflowAction,
  WorkflowDefinition,
  WorkflowRecordDto,
  WorkflowTrigger,
  WorkspaceLabelDto,
  WorkspaceMemberSummaryDto
} from '@subiza/shared'
import { WORKFLOW_TRIGGER_VALUES, workflowDefinitionSchema } from '@subiza/shared'
import {
  CheckCircle2,
  Code2,
  FlaskConical,
  GitBranch,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Workflow
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  ACTION_TYPE_LABELS,
  createDefaultWorkflowAction,
  describeWorkflowAction,
  WorkflowActionEditor
} from '@/components/workflows/workflow-action-editor'
import { WorkflowConditionEditor } from '@/components/workflows/workflow-condition-editor'
import { WorkflowSimulatorPanel } from '@/components/workflows/workflow-simulator-panel'
import { WORKFLOW_TEMPLATES } from '@/components/workflows/workflow-templates'
import { saveWorkflow, updateWorkflow, validateWorkflow } from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

const TRIGGER_LABELS: Record<WorkflowTrigger, MessageDescriptor> = {
  'conversation.created': msg({
    message: 'Conversation created',
    comment: 'Workflow trigger option label'
  }),
  'timeline_event.created': msg({
    message: 'Message or event created',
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
  manual_macro: msg({ message: 'Manual macro executed', comment: 'Workflow trigger option label' })
}

const DEFAULT_DEFINITION: WorkflowDefinition = {
  version: 1,
  name: 'New workflow',
  enabled: true,
  trigger: 'conversation.created',
  conditions: undefined,
  actions: [{ type: 'add_tags', tags: ['vip'] }],
  branches: []
}

function NodeCard({
  tone,
  title,
  badge,
  children,
  onDelete
}: {
  tone: 'trigger' | 'condition' | 'action' | 'branch'
  title: string
  badge?: string | undefined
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
        <div className="flex items-center gap-2">
          <p className="type-caption font-semibold uppercase tracking-wider text-foreground/90">
            {title}
          </p>
          {badge ? <Badge pill>{badge}</Badge> : null}
        </div>
        {onDelete ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${title}`}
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
    <div className="relative flex h-7 items-center justify-center">
      <div className="h-full w-px bg-border" />
      {label ? (
        <span className="absolute rounded-full border border-border/80 bg-background px-2 py-0.5 font-mono text-[10px] text-subtle-foreground">
          {label}
        </span>
      ) : null}
    </div>
  )
}

export interface WorkflowBuilderProps {
  workspaceId: string
  workflows?: WorkflowRecordDto[]
  selectedWorkflowId?: string | null
  onSelectWorkflow?: (workflowId: string | null) => void
  members?: WorkspaceMemberSummaryDto[]
  teams?: TeamSummary[]
  macros?: MacroDto[]
  labels?: WorkspaceLabelDto[]
  onSaved: () => void
}

export function WorkflowBuilder({
  workspaceId,
  workflows = [],
  selectedWorkflowId = null,
  onSelectWorkflow,
  members = [],
  teams = [],
  macros = [],
  labels = [],
  onSaved
}: WorkflowBuilderProps) {
  const { t } = useLingui()
  const [definition, setDefinition] = useState<WorkflowDefinition>(DEFAULT_DEFINITION)
  const [yamlMode, setYamlMode] = useState(false)
  const [showSimulator, setShowSimulator] = useState(false)
  const [validation, setValidation] = useState<{ valid: boolean; errors: string[] } | null>(null)
  const [editingWorkflowId, setEditingWorkflowId] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const yamlSource = useMemo(
    () => stringifyYaml(definition, { indent: 2, lineWidth: 100 }),
    [definition]
  )
  const [yamlDraft, setYamlDraft] = useState(yamlSource)

  // Allow parent list cards to load a workflow directly into the builder.
  useEffect(() => {
    if (selectedWorkflowId === editingWorkflowId) return
    if (!selectedWorkflowId) {
      setEditingWorkflowId(null)
      setDefinition(DEFAULT_DEFINITION)
      setValidation(null)
      return
    }
    const found = workflows.find((item) => item.id === selectedWorkflowId)
    if (!found) return
    try {
      const parsed = workflowDefinitionSchema.parse(parseYaml(found.yamlSource))
      setEditingWorkflowId(found.id)
      setDefinition(parsed)
      setYamlDraft(found.yamlSource)
      setValidation(null)
      setNotice(
        t({
          message: `Editing ${found.name}`,
          comment: 'Status notice when loading a workflow into the builder'
        })
      )
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
    }
  }, [editingWorkflowId, selectedWorkflowId, t, workflows])

  function resetBuilder() {
    setEditingWorkflowId(null)
    onSelectWorkflow?.(null)
    setDefinition(DEFAULT_DEFINITION)
    setValidation(null)
    setNotice(null)
  }

  function loadWorkflow(workflowId: string) {
    const workflow = workflows.find((item) => item.id === workflowId)
    if (!workflow) return
    try {
      const parsed = workflowDefinitionSchema.parse(parseYaml(workflow.yamlSource))
      setEditingWorkflowId(workflow.id)
      onSelectWorkflow?.(workflow.id)
      setDefinition(parsed)
      setYamlDraft(workflow.yamlSource)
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

  function applyTemplate(templateDef: WorkflowDefinition) {
    setEditingWorkflowId(null)
    onSelectWorkflow?.(null)
    setDefinition(structuredClone(templateDef))
    setYamlMode(false)
    setValidation(null)
    setNotice(t`Starter template loaded — customize and save`)
  }

  function updateDefinition(patch: Partial<WorkflowDefinition>) {
    setDefinition((current) => ({ ...current, ...patch }))
    setValidation(null)
  }

  function updateAction(index: number, action: WorkflowAction) {
    setDefinition((current) => ({
      ...current,
      actions: current.actions.map((item, itemIndex) => (itemIndex === index ? action : item))
    }))
    setValidation(null)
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
    setValidation(null)
  }

  function removeBranchAction(branchIndex: number, actionIndex: number) {
    setDefinition((current) => ({
      ...current,
      branches: current.branches.map((branch, index) => {
        if (index !== branchIndex || branch.actions.length <= 1) return branch
        return {
          ...branch,
          actions: branch.actions.filter((_, i) => i !== actionIndex)
        }
      })
    }))
    setValidation(null)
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
    const source = yamlMode ? yamlDraft : yamlSource
    const result = await validateWorkflow(workspaceId, source)
    setValidation({ valid: result.valid, errors: result.errors })
    return result.valid
  }

  async function save() {
    setIsSaving(true)
    try {
      const source = yamlMode ? yamlDraft : yamlSource
      if (!(await validate())) {
        toast.error(t`Workflow validation failed`)
        return
      }
      const result = editingWorkflowId
        ? await updateWorkflow(workspaceId, editingWorkflowId, source)
        : await saveWorkflow(workspaceId, source)
      if (!editingWorkflowId && result.workflow?.id) {
        setEditingWorkflowId(result.workflow.id)
        onSelectWorkflow?.(result.workflow.id)
      }
      const label = editingWorkflowId ? t`Workflow updated` : t`Workflow saved`
      setNotice(label)
      toast.success(label, definition.name)
      onSaved()
    } catch (err) {
      const message = err instanceof Error ? err.message : t`Failed to save workflow`
      setNotice(message)
      toast.error(t`Failed to save workflow`, message)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Top toolbar: workflow picker, starter templates, simulator & YAML toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-56">
            <Select
              aria-label={t`Select workflow to edit`}
              value={editingWorkflowId ?? ''}
              onChange={(e) => (e.target.value ? loadWorkflow(e.target.value) : resetBuilder())}
              className="h-8 text-xs"
            >
              <option value="">{t`+ Create new workflow`}</option>
              {workflows.map((workflow) => (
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
            <>
              <Badge pill tone="info">
                <Trans>Editing saved</Trans>
              </Badge>
              <Button type="button" variant="ghost" size="xs" onClick={resetBuilder}>
                <RotateCcw className="h-3 w-3" />
                <Trans comment="Button resetting workflow builder to a blank new workflow">
                  New
                </Trans>
              </Button>
            </>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant={showSimulator ? 'primary' : 'secondary'}
            size="xs"
            onClick={() => setShowSimulator((prev) => !prev)}
          >
            <FlaskConical className="h-3 w-3" />
            <Trans>Test / Dry-Run</Trans>
          </Button>
          <Button type="button" variant="secondary" size="xs" onClick={syncYamlEditor}>
            {yamlMode ? <Workflow className="h-3 w-3" /> : <Code2 className="h-3 w-3" />}
            {yamlMode ? <Trans>Visual editor</Trans> : <Trans>YAML editor</Trans>}
          </Button>
        </div>
      </div>

      {/* Starter templates strip when building a new workflow */}
      {!editingWorkflowId ? (
        <div className="rounded-xl border border-border/70 bg-background/50 p-2.5 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-subtle-foreground">
            <Sparkles className="h-3 w-3 text-primary-text" />
            <Trans>Quick-start templates</Trans>
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
            {WORKFLOW_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => applyTemplate(tpl.definition)}
                className="cursor-pointer rounded-lg border border-border/80 bg-card px-2.5 py-2 text-left transition-colors hover:border-primary/45 hover:bg-primary-subtle/20 active:scale-[0.99]"
              >
                <p className="text-[11px] font-semibold text-foreground">{t(tpl.title)}</p>
                <p className="mt-0.5 line-clamp-2 text-[10px] text-muted-foreground">
                  {t(tpl.description)}
                </p>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Name + Enabled bar */}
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
            id="workflow-enabled-switch"
            aria-label={t`Workflow enabled`}
            checked={definition.enabled}
            onCheckedChange={(checked) => updateDefinition({ enabled: checked })}
          />
          <label
            htmlFor="workflow-enabled-switch"
            className="cursor-pointer text-xs text-muted-foreground"
          >
            <Trans comment="Toggle label indicating whether the workflow is active">Enabled</Trans>
          </label>
        </div>
      </div>

      {/* Optional inline Dry-Run Simulator */}
      {showSimulator ? (
        <WorkflowSimulatorPanel
          workspaceId={workspaceId}
          yamlSource={yamlMode ? yamlDraft : yamlSource}
        />
      ) : null}

      {yamlMode ? (
        <div className="space-y-2.5">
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
          <div className="mx-auto flex min-w-[600px] max-w-4xl flex-col items-center">
            <div className="w-full max-w-md">
              <NodeCard
                tone="trigger"
                title={t({
                  message: 'Trigger',
                  comment: 'Workflow builder node card title for the event trigger'
                })}
              >
                <Select
                  aria-label={t`Workflow trigger`}
                  value={definition.trigger}
                  onChange={(e) => updateDefinition({ trigger: e.target.value as WorkflowTrigger })}
                  className="h-8 text-xs"
                >
                  {WORKFLOW_TRIGGER_VALUES.map((trigger) => (
                    <option key={trigger} value={trigger}>
                      {t(TRIGGER_LABELS[trigger])}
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

            <div className="w-full max-w-xl">
              <NodeCard
                tone="condition"
                title={t`Entry conditions`}
                onDelete={
                  definition.conditions
                    ? () => updateDefinition({ conditions: undefined })
                    : undefined
                }
              >
                <WorkflowConditionEditor
                  value={definition.conditions}
                  onChange={(next) => updateDefinition({ conditions: next })}
                  onOpenYaml={syncYamlEditor}
                />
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
                    <Trans>Default path actions</Trans>
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() =>
                      setDefinition((current) => ({
                        ...current,
                        actions: [...current.actions, createDefaultWorkflowAction('add_tags')]
                      }))
                    }
                  >
                    <Plus className="h-3 w-3" />
                    <Trans comment="Button that adds an action step to the workflow default path">
                      Action
                    </Trans>
                  </Button>
                </div>
                {definition.actions.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border/80 bg-card/50 p-4 text-center text-[11px] text-subtle-foreground">
                    <Trans>
                      No default actions. Add an action or configure conditional branches.
                    </Trans>
                  </div>
                ) : (
                  definition.actions.map((action, index) => (
                    <NodeCard
                      // biome-ignore lint/suspicious/noArrayIndexKey: Draft actions have no server id before persistence.
                      key={`${action.type}-${index}`}
                      tone="action"
                      title={t(ACTION_TYPE_LABELS[action.type])}
                      badge={`#${index + 1}`}
                      onDelete={() =>
                        setDefinition((current) => ({
                          ...current,
                          actions: current.actions.filter((_, i) => i !== index)
                        }))
                      }
                    >
                      <WorkflowActionEditor
                        action={action}
                        onChange={(next) => updateAction(index, next)}
                        members={members}
                        teams={teams}
                        macros={macros}
                        labels={labels}
                      />
                      <p className="mt-2 truncate font-mono type-micro text-subtle-foreground">
                        {describeWorkflowAction(action)}
                      </p>
                    </NodeCard>
                  ))
                )}
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <GitBranch className="h-3.5 w-3.5 text-primary-text" />
                    <Trans comment="Heading for conditional branches in the workflow builder">
                      Conditional branches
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
                              value: 'email'
                            },
                            actions: [createDefaultWorkflowAction('add_tags')]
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
                {definition.branches.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border/80 bg-card/50 p-4 text-center text-[11px] text-subtle-foreground">
                    <Trans>
                      Branches run additional actions when extra conditions match (evaluated top to
                      bottom).
                    </Trans>
                  </div>
                ) : (
                  definition.branches.map((branch, branchIndex) => (
                    <NodeCard
                      // biome-ignore lint/suspicious/noArrayIndexKey: Draft branches have no server id before persistence.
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
                      <div className="space-y-2.5">
                        <Input
                          aria-label={t`Branch name`}
                          value={branch.name}
                          onChange={(e) =>
                            setDefinition((current) => ({
                              ...current,
                              branches: current.branches.map((item, i) =>
                                i === branchIndex ? { ...item, name: e.target.value } : item
                              )
                            }))
                          }
                          className="h-8 text-xs font-medium"
                        />

                        <WorkflowConditionEditor
                          compact
                          required
                          defaultField="conversation.channel"
                          defaultValue="email"
                          value={branch.conditions}
                          onChange={(next) => {
                            if (!next) return
                            setDefinition((current) => ({
                              ...current,
                              branches: current.branches.map((item, i) =>
                                i === branchIndex ? { ...item, conditions: next } : item
                              )
                            }))
                          }}
                          onOpenYaml={syncYamlEditor}
                        />

                        <div className="space-y-2 pt-1">
                          {branch.actions.map((action, actionIndex) => (
                            <div
                              // biome-ignore lint/suspicious/noArrayIndexKey: Branch draft actions have no server id.
                              key={`${action.type}-${actionIndex}`}
                              className="rounded-lg border border-border/80 bg-background/80 p-2.5"
                            >
                              <div className="mb-1.5 flex items-center justify-between gap-2">
                                <span className="type-micro font-medium text-muted-foreground">
                                  {t(ACTION_TYPE_LABELS[action.type])}
                                </span>
                                {branch.actions.length > 1 ? (
                                  <button
                                    type="button"
                                    aria-label={t`Remove branch action`}
                                    onClick={() => removeBranchAction(branchIndex, actionIndex)}
                                    className="cursor-pointer rounded p-0.5 text-subtle-foreground hover:text-destructive"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                ) : null}
                              </div>
                              <WorkflowActionEditor
                                action={action}
                                onChange={(next) =>
                                  updateBranchAction(branchIndex, actionIndex, next)
                                }
                                members={members}
                                teams={teams}
                                macros={macros}
                                labels={labels}
                              />
                            </div>
                          ))}
                        </div>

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
                                      actions: [
                                        ...item.actions,
                                        createDefaultWorkflowAction('reply_template')
                                      ]
                                    }
                                  : item
                              )
                            }))
                          }
                        >
                          <Plus className="h-3 w-3" />
                          <Trans>Add branch action</Trans>
                        </Button>
                      </div>
                    </NodeCard>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Save / Validate footer */}
      <div className="flex flex-wrap items-center gap-2.5">
        <Button type="button" variant="secondary" size="sm" onClick={() => void validate()}>
          <CheckCircle2 className="h-3.5 w-3.5" />
          <Trans comment="Button that validates the workflow YAML definition">Validate</Trans>
        </Button>
        <Button type="button" size="sm" disabled={isSaving} onClick={() => void save()}>
          <Play className="h-3 w-3" />
          {isSaving ? (
            <Trans comment="Loading label while saving a workflow">Saving...</Trans>
          ) : editingWorkflowId ? (
            <Trans>Update workflow</Trans>
          ) : (
            <Trans>Save workflow</Trans>
          )}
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
