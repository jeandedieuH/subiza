import type { SavedSegmentDto, SegmentFilter, UpsertSavedSegmentInput } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Filter, Loader2, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import {
  createSavedSegment,
  deleteSavedSegment,
  fetchSavedSegments,
  updateSavedSegment
} from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

export interface SegmentsSidebarProps {
  workspaceId: string
  scope: 'contact' | 'company'
  selectedSegmentId: string | null
  onSelectSegment: (segmentId: string | null) => void
  readOnly?: boolean
}

const OPERATOR_LABELS: Record<SegmentFilter['operator'], string> = {
  equals: 'equals',
  not_equals: 'does not equal',
  contains: 'contains',
  not_contains: 'does not contain',
  exists: 'exists',
  not_exists: 'does not exist',
  in: 'is one of',
  not_in: 'is not one of',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤'
}

// Field suggestions per scope — attributes.<key> is documented for custom fields.
const CONTACT_FIELD_SUGGESTIONS = [
  'name',
  'email',
  'phone',
  'locale',
  'timezone',
  'location',
  'blocked',
  'company_id',
  'first_seen_at',
  'last_seen_at',
  'created_at',
  'attributes.<key>'
]

const COMPANY_FIELD_SUGGESTIONS = [
  'name',
  'domain',
  'description',
  'created_at',
  'attributes.<key>'
]

/**
 * Saved-segment navigation for the CRM directory. Segments are workspace-shared
 * filter sets evaluated server-side; selecting one scopes the list view.
 */
export function SegmentsSidebar({
  workspaceId,
  scope,
  selectedSegmentId,
  onSelectSegment,
  readOnly
}: SegmentsSidebarProps) {
  const queryClient = useQueryClient()
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingSegment, setEditingSegment] = useState<SavedSegmentDto | null>(null)

  const segmentsQuery = useQuery({
    queryKey: ['saved-segments', workspaceId],
    queryFn: () => fetchSavedSegments(workspaceId),
    enabled: Boolean(workspaceId)
  })

  const deleteMutation = useMutation({
    mutationFn: (segmentId: string) => deleteSavedSegment({ workspaceId, segmentId }),
    onSuccess: (_data, segmentId) => {
      if (selectedSegmentId === segmentId) onSelectSegment(null)
      void queryClient.invalidateQueries({ queryKey: ['saved-segments', workspaceId] })
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : 'Failed to delete segment')
  })

  const segments = (segmentsQuery.data?.segments ?? []).filter((segment) => segment.scope === scope)

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between px-2 pb-1">
        <span className="type-micro font-semibold uppercase tracking-wide text-subtle-foreground">
          Segments
        </span>
        {!readOnly ? (
          <button
            type="button"
            onClick={() => {
              setEditingSegment(null)
              setEditorOpen(true)
            }}
            className="cursor-pointer rounded p-0.5 text-subtle-foreground transition-colors hover:text-foreground"
            aria-label="Create segment"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <button
        type="button"
        onClick={() => onSelectSegment(null)}
        className={cn(
          'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
          selectedSegmentId === null
            ? 'bg-accent/15 font-medium text-foreground'
            : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
        )}
      >
        <Users className="h-3.5 w-3.5 shrink-0" />
        All {scope === 'contact' ? 'contacts' : 'companies'}
      </button>

      {segments.map((segment) => (
        <div key={segment.id} className="group relative">
          <button
            type="button"
            onClick={() => onSelectSegment(segment.id)}
            className={cn(
              'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
              selectedSegmentId === segment.id
                ? 'bg-accent/15 font-medium text-foreground'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
            )}
          >
            <Filter className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{segment.name}</span>
          </button>
          {!readOnly ? (
            <div className="absolute right-1 top-1/2 hidden -translate-y-1/2 gap-0.5 group-hover:flex">
              <button
                type="button"
                onClick={() => {
                  setEditingSegment(segment)
                  setEditorOpen(true)
                }}
                className="cursor-pointer rounded p-0.5 text-subtle-foreground hover:text-foreground"
                aria-label={`Edit ${segment.name}`}
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => deleteMutation.mutate(segment.id)}
                className="cursor-pointer rounded p-0.5 text-subtle-foreground hover:text-destructive"
                aria-label={`Delete ${segment.name}`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ) : null}
        </div>
      ))}

      {segmentsQuery.isLoading ? (
        <p className="px-2 type-micro text-subtle-foreground">Loading…</p>
      ) : null}

      {editorOpen ? (
        <SegmentEditorDialog
          workspaceId={workspaceId}
          scope={scope}
          segment={editingSegment}
          onClose={() => setEditorOpen(false)}
        />
      ) : null}
    </div>
  )
}

function SegmentEditorDialog({
  workspaceId,
  scope,
  segment,
  onClose
}: {
  workspaceId: string
  scope: 'contact' | 'company'
  segment: SavedSegmentDto | null
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(segment?.name ?? '')
  const [filters, setFilters] = useState<Array<SegmentFilter & { rowId: string }>>(
    segment?.filters.filters.map((filter, idx) => ({ ...filter, rowId: `row-${idx}` })) ?? []
  )
  const nextRowId = useRef(1000)

  const saveMutation = useMutation({
    mutationFn: (input: UpsertSavedSegmentInput) =>
      segment
        ? updateSavedSegment({ workspaceId, segmentId: segment.id, data: input })
        : createSavedSegment({ workspaceId, data: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['saved-segments', workspaceId] })
      toast.success(segment ? 'Segment updated' : 'Segment created')
      onClose()
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : 'Failed to save segment')
  })

  const suggestions = scope === 'contact' ? CONTACT_FIELD_SUGGESTIONS : COMPANY_FIELD_SUGGESTIONS

  function updateFilter(index: number, patch: Partial<SegmentFilter>) {
    setFilters((current) =>
      current.map((filter, i) => (i === index ? { ...filter, ...patch } : filter))
    )
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={segment ? 'Edit segment' : 'New segment'}
      description="Filters are combined with AND. Use attributes.<key> for custom attributes."
      maxWidth="lg"
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          const cleaned = filters
            .filter((filter) => filter.field.trim())
            .map(({ rowId: _rowId, ...filter }) => ({
              ...filter,
              field: filter.field.trim()
            }))
          saveMutation.mutate({
            name: name.trim(),
            scope,
            filters: { filters: cleaned }
          })
        }}
      >
        <div className="space-y-1">
          <label htmlFor="segment-name" className="text-xs font-medium text-foreground">
            Name
          </label>
          <Input
            id="segment-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. VIP customers"
            required
            maxLength={120}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-foreground">Filters</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setFilters((current) => [
                  ...current,
                  { field: '', operator: 'equals', value: '', rowId: `row-${nextRowId.current++}` }
                ])
              }
            >
              <Plus className="h-3.5 w-3.5" /> Add filter
            </Button>
          </div>

          {filters.length === 0 ? (
            <p className="type-micro text-subtle-foreground">
              No filters — this segment matches every {scope}.
            </p>
          ) : (
            <div className="space-y-2">
              {filters.map((filter, index) => {
                const needsValue = !['exists', 'not_exists'].includes(filter.operator)
                const isList = ['in', 'not_in'].includes(filter.operator)
                return (
                  <div
                    key={filter.rowId}
                    className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/70 bg-card/60 p-2"
                  >
                    <Input
                      value={filter.field}
                      onChange={(e) => updateFilter(index, { field: e.target.value })}
                      placeholder="field"
                      list={`segment-fields-${scope}`}
                      className="w-40 font-mono type-micro"
                      aria-label="Field"
                    />
                    <Select
                      value={filter.operator}
                      onChange={(e) =>
                        updateFilter(index, {
                          operator: e.target.value as SegmentFilter['operator']
                        })
                      }
                      className="w-36"
                      aria-label="Operator"
                    >
                      {(Object.keys(OPERATOR_LABELS) as SegmentFilter['operator'][]).map((op) => (
                        <option key={op} value={op}>
                          {OPERATOR_LABELS[op]}
                        </option>
                      ))}
                    </Select>
                    {needsValue ? (
                      <Input
                        value={
                          Array.isArray(filter.value)
                            ? filter.value.join(', ')
                            : filter.value === null || filter.value === undefined
                              ? ''
                              : String(filter.value)
                        }
                        onChange={(e) => {
                          const raw = e.target.value
                          updateFilter(index, {
                            value: isList
                              ? raw
                                  .split(',')
                                  .map((part) => part.trim())
                                  .filter(Boolean)
                              : raw
                          })
                        }}
                        placeholder={isList ? 'comma, separated, values' : 'value'}
                        className="min-w-32 flex-1"
                        aria-label="Value"
                      />
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setFilters((current) => current.filter((_, i) => i !== index))}
                      className="cursor-pointer text-subtle-foreground hover:text-destructive"
                      aria-label="Remove filter"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
          <datalist id={`segment-fields-${scope}`}>
            {suggestions.map((suggestion) => (
              <option key={suggestion} value={suggestion} />
            ))}
          </datalist>
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!name.trim() || saveMutation.isPending}>
            {saveMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {segment ? 'Save changes' : 'Create segment'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
