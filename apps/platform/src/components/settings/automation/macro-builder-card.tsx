import { Trans, useLingui } from '@lingui/react/macro'
import {
  CONVERSATION_PRIORITY_VALUES,
  CONVERSATION_STATUS_VALUES,
  type ConversationPriority,
  type ConversationStatus,
  type WorkflowAction
} from '@subiza/shared'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { createMacro } from '@/lib/api'
import { toast } from '@/stores/toast-store'

type MacroActionDraft =
  | { id: string; type: 'set_status'; status: ConversationStatus }
  | { id: string; type: 'set_priority'; priority: ConversationPriority }
  | { id: string; type: 'add_tags'; rawTags: string }
  | { id: string; type: 'remove_tags'; rawTags: string }

export function MacroBuilderCard({
  workspaceId,
  onCreated
}: {
  workspaceId: string
  onCreated: () => Promise<void> | void
}) {
  const { t } = useLingui()
  const [title, setTitle] = useState('Acknowledge & tag')
  const [shortcut, setShortcut] = useState('')
  const [bodyMarkdown, setBodyMarkdown] = useState(
    'Thanks for reaching out — we are looking into this now.'
  )
  const [actions, setActions] = useState<MacroActionDraft[]>([])
  const [isSaving, setIsSaving] = useState(false)

  function addAction(type: MacroActionDraft['type']) {
    const id = crypto.randomUUID()
    if (type === 'set_status')
      setActions((prev) => [...prev, { id, type: 'set_status', status: 'resolved' }])
    else if (type === 'set_priority')
      setActions((prev) => [...prev, { id, type: 'set_priority', priority: 'high' }])
    else if (type === 'add_tags')
      setActions((prev) => [...prev, { id, type: 'add_tags', rawTags: 'vip' }])
    else setActions((prev) => [...prev, { id, type: 'remove_tags', rawTags: '' }])
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    setIsSaving(true)
    try {
      const compiledActions: WorkflowAction[] = actions
        .map((item): WorkflowAction | null => {
          if (item.type === 'set_status') return { type: 'set_status', status: item.status }
          if (item.type === 'set_priority') return { type: 'set_priority', priority: item.priority }
          const tags = item.rawTags
            .split(',')
            .map((tag) => tag.trim())
            .filter(Boolean)
          if (tags.length === 0) return null
          return { type: item.type, tags }
        })
        .filter((a): a is WorkflowAction => a !== null)

      await createMacro(workspaceId, {
        title: title.trim(),
        shortcut: shortcut.trim() || null,
        bodyMarkdown,
        actions: compiledActions,
        visibility: 'workspace'
      })
      toast.success(t`Macro created`, title.trim())
      setActions([])
      setShortcut('')
      await onCreated()
    } catch (err) {
      toast.error(
        t`Macro creation failed`,
        err instanceof Error
          ? err.message
          : t({ message: 'Failed', comment: 'Fallback error detail when creating a macro fails' })
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Trans>Create Canned Macro</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>
            Combine reusable reply markdown with automated status, priority, and tag actions.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-3" onSubmit={(e) => void handleSubmit(e)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>
                <Trans comment="Input label for the canned macro title">Title</Trans>
              </Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            <div>
              <Label>
                <Trans>Shortcut (optional)</Trans>
              </Label>
              <Input
                value={shortcut}
                onChange={(e) => setShortcut(e.target.value)}
                placeholder="ack"
              />
            </div>
          </div>

          <div>
            <Label>
              <Trans>Reply Markdown</Trans>
            </Label>
            <Textarea value={bodyMarkdown} onChange={(e) => setBodyMarkdown(e.target.value)} />
          </div>

          <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>
                <Trans>Follow-up Actions</Trans>
              </Label>
              <div className="flex flex-wrap gap-1">
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => addAction('set_status')}
                >
                  <Trans comment="Button that appends a set-status action to a macro">
                    + Status
                  </Trans>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => addAction('set_priority')}
                >
                  <Trans comment="Button that appends a set-priority action to a macro">
                    + Priority
                  </Trans>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => addAction('add_tags')}
                >
                  <Trans comment="Button that appends an add-tags action to a macro">
                    + Add Tags
                  </Trans>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => addAction('remove_tags')}
                >
                  <Trans comment="Button that appends a remove-tags action to a macro">
                    + Remove Tags
                  </Trans>
                </Button>
              </div>
            </div>

            {actions.length === 0 ? (
              <p className="type-caption text-subtle-foreground">
                <Trans>
                  No extra actions. Add actions to run automatically when invoked via #.
                </Trans>
              </p>
            ) : (
              <div className="space-y-2">
                {actions.map((action, idx) => (
                  <div key={action.id} className="flex items-center gap-2 text-xs">
                    <span className="w-24 shrink-0 font-mono type-micro text-muted-foreground">
                      {action.type}
                    </span>
                    {action.type === 'set_status' ? (
                      <Select
                        value={action.status}
                        onChange={(e) => {
                          const next = [...actions]
                          next[idx] = {
                            id: action.id,
                            type: 'set_status',
                            status: e.target.value as ConversationStatus
                          }
                          setActions(next)
                        }}
                      >
                        {CONVERSATION_STATUS_VALUES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </Select>
                    ) : action.type === 'set_priority' ? (
                      <Select
                        value={action.priority}
                        onChange={(e) => {
                          const next = [...actions]
                          next[idx] = {
                            id: action.id,
                            type: 'set_priority',
                            priority: e.target.value as ConversationPriority
                          }
                          setActions(next)
                        }}
                      >
                        {CONVERSATION_PRIORITY_VALUES.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Input
                        value={action.rawTags}
                        onChange={(e) => {
                          const next = [...actions]
                          next[idx] = { id: action.id, type: action.type, rawTags: e.target.value }
                          setActions(next)
                        }}
                        placeholder={t`comma-separated tags`}
                      />
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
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

          <Button size="md" type="submit" disabled={isSaving}>
            <Plus className="h-3.5 w-3.5" />
            {isSaving ? (
              <Trans comment="Submit button loading state while saving a macro">Saving...</Trans>
            ) : (
              <Trans>Create macro</Trans>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
