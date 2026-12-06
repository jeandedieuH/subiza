import {
  CONVERSATION_CHANNEL_VALUES,
  CONVERSATION_PRIORITY_VALUES,
  CONVERSATION_STATUS_VALUES,
  type SavedViewFilters,
  type TeamSummary,
  type WorkspaceLabelDto,
  type WorkspaceMemberSummaryDto
} from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { BookmarkPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { upsertSavedView } from '@/lib/api'
import { useInboxStore } from '@/stores/inbox-store'
import { toast } from '@/stores/toast-store'

interface FilterBuilderDialogProps {
  open: boolean
  onClose: () => void
  workspaceId: string
  members: WorkspaceMemberSummaryDto[]
  teams: TeamSummary[]
  labels: WorkspaceLabelDto[]
}

export function FilterBuilderDialog({
  open,
  onClose,
  workspaceId,
  members,
  teams,
  labels
}: FilterBuilderDialogProps) {
  const queryClient = useQueryClient()
  const { activeFilters, sortBy, sortDir, setActiveFilters, clearActiveFilters, setSorting } =
    useInboxStore()

  const [draftFilters, setDraftFilters] = useState<SavedViewFilters>(activeFilters)
  const [draftSortBy, setDraftSortBy] = useState(sortBy)
  const [draftSortDir, setDraftSortDir] = useState(sortDir)
  const [viewName, setViewName] = useState('')
  const [viewVisibility, setViewVisibility] = useState<'personal' | 'workspace'>('personal')

  useEffect(() => {
    if (!open) return
    setDraftFilters(activeFilters)
    setDraftSortBy(sortBy)
    setDraftSortDir(sortDir)
  }, [activeFilters, open, sortBy, sortDir])

  const saveViewMutation = useMutation({
    mutationFn: () =>
      upsertSavedView(workspaceId, {
        name: viewName.trim(),
        visibility: viewVisibility,
        filters: draftFilters,
        sortBy: draftSortBy,
        sortDir: draftSortDir
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['saved-views', workspaceId] })
      toast.success('Saved view created', viewName.trim())
      setViewName('')
    },
    onError: (err) => {
      toast.error('Could not save view', err instanceof Error ? err.message : 'Failed')
    }
  })

  function handleApply() {
    setActiveFilters(draftFilters)
    setSorting(draftSortBy, draftSortDir)
    onClose()
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Filter & Sort Conversations"
      description="Combine predicates to narrow the inbox, or save as a reusable view."
      maxWidth="md"
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label>Status</Label>
            <Select
              value={draftFilters.status ?? ''}
              onChange={(e) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  status: (e.target.value || undefined) as SavedViewFilters['status']
                }))
              }
            >
              <option value="">Any status</option>
              {CONVERSATION_STATUS_VALUES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1">
            <Label>Priority</Label>
            <Select
              value={draftFilters.priority ?? ''}
              onChange={(e) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  priority: (e.target.value || undefined) as SavedViewFilters['priority']
                }))
              }
            >
              <option value="">Any priority</option>
              {CONVERSATION_PRIORITY_VALUES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1">
            <Label>Channel</Label>
            <Select
              value={draftFilters.channel ?? ''}
              onChange={(e) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  channel: (e.target.value || undefined) as SavedViewFilters['channel']
                }))
              }
            >
              <option value="">Any channel</option>
              {CONVERSATION_CHANNEL_VALUES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1">
            <Label>Label</Label>
            <Select
              value={draftFilters.label ?? ''}
              onChange={(e) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  label: e.target.value || undefined
                }))
              }
            >
              <option value="">Any label</option>
              {labels.map((l) => (
                <option key={l.id} value={l.slug}>
                  {l.title}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1">
            <Label>Assignee</Label>
            <Select
              value={draftFilters.assigneeId ?? ''}
              onChange={(e) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  assigneeId: e.target.value || undefined
                }))
              }
            >
              <option value="">Any assignee</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1">
            <Label>Team</Label>
            <Select
              value={draftFilters.teamId ?? ''}
              onChange={(e) =>
                setDraftFilters((prev) => ({
                  ...prev,
                  teamId: e.target.value || undefined
                }))
              }
            >
              <option value="">Any team</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 border-t border-border/70 pt-3">
          <div className="space-y-1">
            <Label>Sort by</Label>
            <Select
              value={draftSortBy}
              onChange={(e) => setDraftSortBy(e.target.value as typeof sortBy)}
            >
              <option value="last_event_at">Latest activity</option>
              <option value="created_at">Created date</option>
              <option value="priority">Priority</option>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Direction</Label>
            <Select
              value={draftSortDir}
              onChange={(e) => setDraftSortDir(e.target.value as typeof sortDir)}
            >
              <option value="desc">Newest / Highest first</option>
              <option value="asc">Oldest / Lowest first</option>
            </Select>
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-border/80 bg-background/60 p-3">
          <Label>Save as View (optional)</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              placeholder="e.g. Urgent Unassigned"
              className="h-8 flex-1 text-xs"
            />
            <Select
              value={viewVisibility}
              onChange={(e) => setViewVisibility(e.target.value as 'personal' | 'workspace')}
              className="w-32"
            >
              <option value="personal">Personal</option>
              <option value="workspace">Workspace</option>
            </Select>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={!viewName.trim() || saveViewMutation.isPending}
              onClick={() => saveViewMutation.mutate()}
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              Save View
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraftFilters({})
              clearActiveFilters()
              setSorting('last_event_at', 'desc')
              onClose()
            }}
          >
            Reset all
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={handleApply}>
              Apply Filters
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
