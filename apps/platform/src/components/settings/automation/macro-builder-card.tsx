import { Trans, useLingui } from '@lingui/react/macro'
import {
  CONVERSATION_PRIORITY_VALUES,
  CONVERSATION_STATUS_VALUES,
  type ConversationPriority,
  type ConversationStatus,
  type MacroDto,
  type TeamSummary,
  type WorkflowAction,
  type WorkspaceLabelDto,
  type WorkspaceMemberSummaryDto
} from '@subiza/shared'
import { Plus, RotateCcw, Save, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { createMacro, updateMacro } from '@/lib/api'
import { toast } from '@/stores/toast-store'

type MacroActionDraft =
  | { id: string; type: 'set_status'; status: ConversationStatus; snoozeMinutes?: number }
  | { id: string; type: 'set_priority'; priority: ConversationPriority }
  | { id: string; type: 'add_tags'; rawTags: string }
  | { id: string; type: 'remove_tags'; rawTags: string }
  | { id: string; type: 'assign_agent'; agentEmail: string }
  | { id: string; type: 'assign_team'; teamSlug: string }
  | { id: string; type: 'internal_note'; bodyMarkdown: string }

const MACRO_VARIABLES = [
  '{{contact.name}}',
  '{{contact.email}}',
  '{{agent.name}}',
  '{{conversation.id}}'
] as const

const CONTACT_NAME_TOKEN = '{{contact.name}}'

function actionToDraft(action: WorkflowAction): MacroActionDraft | null {
  const id = crypto.randomUUID()
  switch (action.type) {
    case 'set_status':
      return {
        id,
        type: 'set_status',
        status: action.status,
        ...(action.snoozeMinutes ? { snoozeMinutes: action.snoozeMinutes } : {})
      }
    case 'set_priority':
      return { id, type: 'set_priority', priority: action.priority }
    case 'add_tags':
      return { id, type: 'add_tags', rawTags: action.tags.join(', ') }
    case 'remove_tags':
      return { id, type: 'remove_tags', rawTags: action.tags.join(', ') }
    case 'assign_agent':
      return { id, type: 'assign_agent', agentEmail: action.agentEmail ?? '' }
    case 'assign_team':
      return { id, type: 'assign_team', teamSlug: action.teamSlug ?? '' }
    case 'reply_template':
      if (action.visibility === 'internal') {
        return { id, type: 'internal_note', bodyMarkdown: action.bodyMarkdown }
      }
      return null
    default:
      return null
  }
}

export interface MacroBuilderCardProps {
  workspaceId: string
  editingMacro?: MacroDto | null
  onCancelEdit?: () => void
  members?: WorkspaceMemberSummaryDto[]
  teams?: TeamSummary[]
  labels?: WorkspaceLabelDto[]
  onCreated: () => Promise<void> | void
}

export function MacroBuilderCard({
  workspaceId,
  editingMacro = null,
  onCancelEdit,
  members = [],
  teams = [],
  labels = [],
  onCreated
}: MacroBuilderCardProps) {
  const { t } = useLingui()
  const [title, setTitle] = useState('')
  const [shortcut, setShortcut] = useState('')
  const [visibility, setVisibility] = useState<'workspace' | 'personal'>('workspace')
  const [bodyMarkdown, setBodyMarkdown] = useState('')
  const [actions, setActions] = useState<MacroActionDraft[]>([])
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (editingMacro) {
      setTitle(editingMacro.title)
      setShortcut(editingMacro.shortcut ?? '')
      setVisibility(editingMacro.visibility)
      setBodyMarkdown(editingMacro.bodyMarkdown)
      setActions(
        editingMacro.actions
          .map(actionToDraft)
          .filter((item): item is MacroActionDraft => item !== null)
      )
    } else {
      setTitle('')
      setShortcut('')
      setVisibility('workspace')
      setBodyMarkdown('')
      setActions([])
    }
  }, [editingMacro])

  function addAction(type: MacroActionDraft['type']) {
    const id = crypto.randomUUID()
    if (type === 'set_status')
      setActions((prev) => [...prev, { id, type: 'set_status', status: 'resolved' }])
    else if (type === 'set_priority')
      setActions((prev) => [...prev, { id, type: 'set_priority', priority: 'high' }])
    else if (type === 'add_tags')
      setActions((prev) => [...prev, { id, type: 'add_tags', rawTags: labels[0]?.slug ?? 'vip' }])
    else if (type === 'remove_tags')
      setActions((prev) => [...prev, { id, type: 'remove_tags', rawTags: '' }])
    else if (type === 'assign_agent')
      setActions((prev) => [
        ...prev,
        { id, type: 'assign_agent', agentEmail: members[0]?.email ?? '' }
      ])
    else if (type === 'assign_team')
      setActions((prev) => [...prev, { id, type: 'assign_team', teamSlug: teams[0]?.slug ?? '' }])
    else
      setActions((prev) => [
        ...prev,
        { id, type: 'internal_note', bodyMarkdown: 'Followed up with customer.' }
      ])
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    setIsSaving(true)
    try {
      const compiledActions: WorkflowAction[] = actions
        .map((item): WorkflowAction | null => {
          if (item.type === 'set_status') {
            return {
              type: 'set_status',
              status: item.status,
              ...(item.status === 'snoozed' && item.snoozeMinutes
                ? { snoozeMinutes: item.snoozeMinutes }
                : {})
            }
          }
          if (item.type === 'set_priority') return { type: 'set_priority', priority: item.priority }
          if (item.type === 'assign_agent') {
            return item.agentEmail.trim()
              ? { type: 'assign_agent', agentEmail: item.agentEmail.trim() }
              : null
          }
          if (item.type === 'assign_team') {
            return item.teamSlug.trim()
              ? { type: 'assign_team', teamSlug: item.teamSlug.trim() }
              : null
          }
          if (item.type === 'internal_note') {
            return item.bodyMarkdown.trim()
              ? {
                  type: 'reply_template',
                  visibility: 'internal',
                  bodyMarkdown: item.bodyMarkdown.trim()
                }
              : null
          }
          const tags = item.rawTags
            .split(',')
            .map((tag) => tag.trim())
            .filter(Boolean)
          if (tags.length === 0) return null
          return { type: item.type, tags }
        })
        .filter((a): a is WorkflowAction => a !== null)

      const normalizedShortcut = shortcut.trim().replace(/^[/#]+/, '') || null
      const payload = {
        title: title.trim(),
        shortcut: normalizedShortcut,
        bodyMarkdown,
        actions: compiledActions,
        visibility
      }

      if (editingMacro) {
        await updateMacro(workspaceId, editingMacro.id, payload)
        toast.success(t`Macro updated`, payload.title)
        onCancelEdit?.()
      } else {
        await createMacro(workspaceId, payload)
        toast.success(t`Macro created`, payload.title)
        setTitle('')
        setShortcut('')
        setBodyMarkdown('')
        setActions([])
      }
      await onCreated()
    } catch (err) {
      toast.error(
        editingMacro ? t`Failed to update macro` : t`Macro creation failed`,
        err instanceof Error
          ? err.message
          : t({ message: 'Failed', comment: 'Fallback error detail when saving a macro fails' })
      )
    } finally {
      setIsSaving(false)
    }
  }

  const cleanShortcut = shortcut.trim().replace(/^[/#]+/, '')

  return (
    <Card className="h-fit">
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle>
            {editingMacro ? <Trans>Edit Macro</Trans> : <Trans>Create Canned Macro</Trans>}
          </CardTitle>
          <CardDescription>
            <Trans>
              Combine templated replies with automated status, routing, priority, and tag actions.
            </Trans>
          </CardDescription>
        </div>
        {editingMacro && onCancelEdit ? (
          <Button type="button" variant="ghost" size="xs" onClick={onCancelEdit}>
            <RotateCcw className="h-3 w-3" />
            <Trans comment="Button canceling macro edit mode">Cancel edit</Trans>
          </Button>
        ) : null}
      </CardHeader>

      <CardContent>
        <form className="space-y-3.5 text-xs" onSubmit={(e) => void handleSubmit(e)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="macro-title">
                <Trans comment="Input label for the canned macro title">Title</Trans>
              </Label>
              <Input
                id="macro-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t`e.g. Acknowledge & tag billing`}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="macro-shortcut">
                <Trans>Shortcut (optional)</Trans>
              </Label>
              <Input
                id="macro-shortcut"
                value={shortcut}
                onChange={(e) => setShortcut(e.target.value)}
                placeholder="ack"
                className="font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-border bg-background p-0.5">
              {(['workspace', 'personal'] as const).map((vis) => (
                <button
                  key={vis}
                  type="button"
                  onClick={() => setVisibility(vis)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    visibility === vis
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {vis === 'workspace' ? (
                    <Trans comment="Macro visibility shared with whole workspace">
                      Shared with workspace
                    </Trans>
                  ) : (
                    <Trans comment="Macro visibility private to current user">Personal only</Trans>
                  )}
                </button>
              ))}
            </div>
            {cleanShortcut ? (
              <p className="font-mono text-[10px] text-subtle-foreground">
                <Trans>
                  Type <code className="text-foreground">/{cleanShortcut}</code> to insert or{' '}
                  <code className="text-primary-text">#{cleanShortcut}</code> to run
                </Trans>
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="macro-body">
              <Trans>Reply Markdown</Trans>
            </Label>
            <Textarea
              id="macro-body"
              value={bodyMarkdown}
              onChange={(e) => setBodyMarkdown(e.target.value)}
              placeholder={t({
                message: `Hi ${CONTACT_NAME_TOKEN}, thanks for reaching out — we are looking into this now.`,
                comment:
                  'Example placeholder reply for a canned macro; CONTACT_NAME_TOKEN is a literal variable token'
              })}
              className="min-h-24"
            />
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-subtle-foreground">
                <Trans comment="Prefix before clickable template variable chips">Variables:</Trans>
              </span>
              {MACRO_VARIABLES.map((token) => (
                <button
                  key={token}
                  type="button"
                  onClick={() => setBodyMarkdown((prev) => `${prev}${token}`)}
                  className="cursor-pointer rounded border border-border/70 bg-background px-1.5 py-0.5 font-mono text-[10px] text-subtle-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  {token}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 rounded-xl border border-border/80 bg-background/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>
                <Trans>Follow-up Actions</Trans>
              </Label>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ['set_status', t`+ Status`],
                    ['set_priority', t`+ Priority`],
                    ['add_tags', t`+ Add Tags`],
                    ['remove_tags', t`+ Remove Tags`],
                    ['assign_agent', t`+ Agent`],
                    ['assign_team', t`+ Team`],
                    ['internal_note', t`+ Internal Note`]
                  ] as const
                ).map(([type, label]) => (
                  <Button
                    key={type}
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() => addAction(type)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>

            {actions.length === 0 ? (
              <p className="type-caption text-subtle-foreground">
                <Trans>
                  No follow-up actions. Add actions to run automatically when invoked via # or the
                  composer macro menu.
                </Trans>
              </p>
            ) : (
              <div className="space-y-2">
                {actions.map((action, idx) => (
                  <div
                    key={action.id}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-card/70 p-2 sm:flex-nowrap"
                  >
                    <span className="w-24 shrink-0 font-mono type-micro text-muted-foreground">
                      {action.type.replaceAll('_', ' ')}
                    </span>

                    {action.type === 'set_status' ? (
                      <div className="flex flex-1 gap-1.5">
                        <Select
                          value={action.status}
                          onChange={(e) => {
                            const status = e.target.value as ConversationStatus
                            setActions((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      id: action.id,
                                      type: 'set_status',
                                      status,
                                      ...(status === 'snoozed'
                                        ? { snoozeMinutes: action.snoozeMinutes ?? 60 }
                                        : {})
                                    }
                                  : item
                              )
                            )
                          }}
                          className="h-8 flex-1"
                        >
                          {CONVERSATION_STATUS_VALUES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </Select>
                        {action.status === 'snoozed' ? (
                          <Input
                            type="number"
                            min={1}
                            max={43200}
                            value={action.snoozeMinutes ?? 60}
                            onChange={(e) =>
                              setActions((prev) =>
                                prev.map((item, i) =>
                                  i === idx && item.type === 'set_status'
                                    ? {
                                        ...item,
                                        snoozeMinutes: Math.max(1, Number(e.target.value) || 60)
                                      }
                                    : item
                                )
                              )
                            }
                            placeholder="60m"
                            className="h-8 w-24"
                          />
                        ) : null}
                      </div>
                    ) : action.type === 'set_priority' ? (
                      <Select
                        value={action.priority}
                        onChange={(e) =>
                          setActions((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    id: action.id,
                                    type: 'set_priority',
                                    priority: e.target.value as ConversationPriority
                                  }
                                : item
                            )
                          )
                        }
                        className="h-8 flex-1"
                      >
                        {CONVERSATION_PRIORITY_VALUES.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </Select>
                    ) : action.type === 'assign_agent' ? (
                      members.length > 0 ? (
                        <Select
                          value={action.agentEmail}
                          onChange={(e) =>
                            setActions((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      id: action.id,
                                      type: 'assign_agent',
                                      agentEmail: e.target.value
                                    }
                                  : item
                              )
                            )
                          }
                          className="h-8 flex-1"
                        >
                          <option value="">{t`Select agent...`}</option>
                          {members.map((m) => (
                            <option key={m.userId} value={m.email}>
                              {m.name} ({m.email})
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Input
                          value={action.agentEmail}
                          onChange={(e) =>
                            setActions((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      id: action.id,
                                      type: 'assign_agent',
                                      agentEmail: e.target.value
                                    }
                                  : item
                              )
                            )
                          }
                          placeholder="agent@example.com"
                          className="h-8 flex-1"
                        />
                      )
                    ) : action.type === 'assign_team' ? (
                      teams.length > 0 ? (
                        <Select
                          value={action.teamSlug}
                          onChange={(e) =>
                            setActions((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { id: action.id, type: 'assign_team', teamSlug: e.target.value }
                                  : item
                              )
                            )
                          }
                          className="h-8 flex-1"
                        >
                          <option value="">{t`Select team...`}</option>
                          {teams.map((team) => (
                            <option key={team.id} value={team.slug}>
                              {team.name}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Input
                          value={action.teamSlug}
                          onChange={(e) =>
                            setActions((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { id: action.id, type: 'assign_team', teamSlug: e.target.value }
                                  : item
                              )
                            )
                          }
                          placeholder="support"
                          className="h-8 flex-1"
                        />
                      )
                    ) : action.type === 'internal_note' ? (
                      <Input
                        value={action.bodyMarkdown}
                        onChange={(e) =>
                          setActions((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    id: action.id,
                                    type: 'internal_note',
                                    bodyMarkdown: e.target.value
                                  }
                                : item
                            )
                          )
                        }
                        placeholder={t`Internal note text...`}
                        className="h-8 flex-1"
                      />
                    ) : (
                      <Input
                        value={action.rawTags}
                        onChange={(e) =>
                          setActions((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { id: action.id, type: action.type, rawTags: e.target.value }
                                : item
                            )
                          )
                        }
                        placeholder={t`comma-separated tags`}
                        className="h-8 flex-1"
                      />
                    )}

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0"
                      aria-label={t({
                        message: 'Remove action',
                        comment: 'Aria label for button that removes a macro follow-up action'
                      })}
                      onClick={() => setActions((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <Button size="md" type="submit" disabled={isSaving || !title.trim()}>
            {editingMacro ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {isSaving ? (
              <Trans comment="Submit button loading state while saving a macro">Saving...</Trans>
            ) : editingMacro ? (
              <Trans>Update macro</Trans>
            ) : (
              <Trans>Create macro</Trans>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
