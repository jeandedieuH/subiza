import { Plural, Trans, useLingui } from '@lingui/react/macro'
import type {
  MacroDto,
  TeamSummary,
  WorkspaceLabelDto,
  WorkspaceMemberSummaryDto
} from '@subiza/shared'
import { Lock, MessageSquare, Pencil, Search, Trash2, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { MacroBuilderCard } from '@/components/settings/automation/macro-builder-card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { describeWorkflowAction } from '@/components/workflows/workflow-action-editor'
import { deleteMacro } from '@/lib/api'
import { toast } from '@/stores/toast-store'

export interface MacrosTabProps {
  workspaceId: string
  macros: MacroDto[]
  members?: WorkspaceMemberSummaryDto[]
  teams?: TeamSummary[]
  labels?: WorkspaceLabelDto[]
  onChanged: () => Promise<void> | void
}

export function MacrosTab({
  workspaceId,
  macros,
  members = [],
  teams = [],
  labels = [],
  onChanged
}: MacrosTabProps) {
  const { t } = useLingui()
  const [editingMacro, setEditingMacro] = useState<MacroDto | null>(null)
  const [search, setSearch] = useState('')
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'workspace' | 'personal'>('all')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const filteredMacros = useMemo(() => {
    const q = search.trim().toLowerCase()
    return macros.filter((m) => {
      if (visibilityFilter !== 'all' && m.visibility !== visibilityFilter) return false
      if (!q) return true
      return (
        m.title.toLowerCase().includes(q) ||
        (m.shortcut?.toLowerCase().includes(q) ?? false) ||
        m.bodyMarkdown.toLowerCase().includes(q)
      )
    })
  }, [macros, search, visibilityFilter])

  async function handleDelete(macro: MacroDto) {
    try {
      await deleteMacro(workspaceId, macro.id)
      if (editingMacro?.id === macro.id) setEditingMacro(null)
      setConfirmDeleteId(null)
      toast.info(t`Macro deleted`, macro.title)
      await onChanged()
    } catch (err) {
      toast.error(t`Failed to delete macro`, err instanceof Error ? err.message : t`Request failed`)
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <MacroBuilderCard
        workspaceId={workspaceId}
        editingMacro={editingMacro}
        onCancelEdit={() => setEditingMacro(null)}
        members={members}
        teams={teams}
        labels={labels}
        onCreated={onChanged}
      />

      <Card>
        <CardHeader className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>
                <Trans>Saved Macros</Trans>
              </CardTitle>
              <CardDescription>
                <Trans>Invoke with / to insert text or # to send and execute actions.</Trans>
              </CardDescription>
            </div>
            <Badge pill>{macros.length}</Badge>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t`Search title, shortcut, or text...`}
                className="h-8 ps-8 text-xs"
              />
            </div>
            <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-[11px]">
              {(['all', 'workspace', 'personal'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setVisibilityFilter(mode)}
                  className={`cursor-pointer rounded-md px-2 py-1 font-medium transition-colors ${
                    visibilityFilter === mode
                      ? 'bg-accent text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {mode === 'all' ? (
                    <Trans comment="Filter tab showing all macros">All</Trans>
                  ) : mode === 'workspace' ? (
                    <Trans comment="Filter tab showing workspace-shared macros">Shared</Trans>
                  ) : (
                    <Trans comment="Filter tab showing personal macros">Personal</Trans>
                  )}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {filteredMacros.length > 0 ? (
            <div className="space-y-2.5">
              {filteredMacros.map((macro) => {
                const isEditing = editingMacro?.id === macro.id
                const isConfirming = confirmDeleteId === macro.id

                return (
                  <div
                    key={macro.id}
                    className={`rounded-xl border p-3.5 text-xs space-y-2 transition-colors ${
                      isEditing
                        ? 'border-primary/60 bg-primary-subtle/20'
                        : 'border-border/80 bg-background/60 hover:border-border'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-foreground">{macro.title}</p>
                          {macro.shortcut ? (
                            <span className="rounded border border-border/80 bg-card px-1.5 py-0.5 font-mono text-[10px] text-primary-text">
                              /{macro.shortcut}
                            </span>
                          ) : null}
                          <Badge pill tone={macro.visibility === 'workspace' ? 'info' : 'neutral'}>
                            {macro.visibility === 'workspace' ? (
                              <Users className="h-2.5 w-2.5" />
                            ) : (
                              <Lock className="h-2.5 w-2.5" />
                            )}
                            {macro.visibility === 'workspace' ? (
                              <Trans comment="Macro visibility badge">Shared</Trans>
                            ) : (
                              <Trans comment="Macro visibility badge">Personal</Trans>
                            )}
                          </Badge>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t({
                            message: `Edit ${macro.title}`,
                            comment: 'Accessible label for macro edit button'
                          })}
                          className="h-7 w-7 text-subtle-foreground hover:text-foreground"
                          onClick={() => setEditingMacro(macro)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {isConfirming ? (
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="destructive"
                              size="xs"
                              onClick={() => void handleDelete(macro)}
                            >
                              <Trans comment="Confirmation button deleting a macro">Delete</Trans>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              <Trans comment="Cancel deleting a macro">Cancel</Trans>
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t({
                              message: `Delete ${macro.title}`,
                              comment: 'Accessible label for macro delete button'
                            })}
                            className="h-7 w-7 text-subtle-foreground hover:text-destructive"
                            onClick={() => setConfirmDeleteId(macro.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {macro.bodyMarkdown ? (
                      <p className="line-clamp-3 whitespace-pre-wrap rounded-lg border border-border/60 bg-card/60 px-2.5 py-2 text-muted-foreground">
                        {macro.bodyMarkdown}
                      </p>
                    ) : null}

                    {macro.actions.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge pill>
                          <Plural
                            value={macro.actions.length}
                            one="# action"
                            other="# actions"
                            comment="Count of follow-up actions attached to a macro"
                          />
                        </Badge>
                        {macro.actions.slice(0, 3).map((action, i) => (
                          <span
                            // biome-ignore lint/suspicious/noArrayIndexKey: Display-only action summary tags.
                            key={`${action.type}-${i}`}
                            className="rounded border border-border/70 bg-card px-1.5 py-0.5 font-mono text-[10px] text-subtle-foreground"
                          >
                            {action.type.replaceAll('_', ' ')}: {describeWorkflowAction(action)}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          ) : (
            <EmptyState
              icon={<MessageSquare className="h-4 w-4" />}
              title={search ? t`No matching macros` : t`No macros yet`}
              description={
                search
                  ? t`Try a different search term or visibility filter.`
                  : t`Create a canned response template to speed up repetitive replies.`
              }
            />
          )}
        </CardContent>
      </Card>
    </div>
  )
}
