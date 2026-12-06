import type { CustomAttributeDefinitionDto, UpsertCustomAttributeInput } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, Settings2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { PageHeader, PageShell } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  createCustomAttribute,
  deleteCustomAttribute,
  fetchCustomAttributes,
  updateCustomAttribute
} from '@/lib/api'
import { toast } from '@/stores/toast-store'

const DATA_TYPES = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'boolean', label: 'Boolean (yes/no)' },
  { value: 'list', label: 'List (one of)' },
  { value: 'link', label: 'Link (URL)' }
] as const

const SCOPES = [
  { value: 'contact', label: 'Contact' },
  { value: 'company', label: 'Company' },
  { value: 'conversation', label: 'Conversation' }
] as const

export interface CustomAttributesPanelProps {
  workspaceId: string | null
  currentRole: string | null
}

/**
 * Settings surface for typed custom attribute definitions. Once defined, values
 * are validated on every write path (REST, widget identify, CSV import, workflows)
 * so bad data can't silently accumulate in the jsonb columns.
 */
export function CustomAttributesPanel({
  workspaceId: workspaceIdProp,
  currentRole
}: CustomAttributesPanelProps) {
  const workspaceId = workspaceIdProp ?? ''
  const canWrite = currentRole === 'owner' || currentRole === 'admin'
  const queryClient = useQueryClient()
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<CustomAttributeDefinitionDto | null>(null)

  const attributesQuery = useQuery({
    queryKey: ['custom-attributes', workspaceId],
    queryFn: () => fetchCustomAttributes(workspaceId),
    enabled: Boolean(workspaceId)
  })

  const deleteMutation = useMutation({
    mutationFn: (attributeId: string) => deleteCustomAttribute({ workspaceId, attributeId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['custom-attributes', workspaceId] })
      toast.success('Attribute deleted')
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : 'Failed to delete attribute')
  })

  const attributes = attributesQuery.data?.attributes ?? []

  return (
    <PageShell>
      <PageHeader
        title="Custom Attributes"
        description="Typed fields stored on contacts, companies and conversations — validated on every write."
        actions={
          canWrite ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setEditing(null)
                setEditorOpen(true)
              }}
            >
              <Plus className="h-3.5 w-3.5" /> New attribute
            </Button>
          ) : undefined
        }
      />

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        {attributesQuery.isLoading ? (
          <p className="type-micro text-subtle-foreground">Loading attributes…</p>
        ) : attributes.length === 0 ? (
          <EmptyState
            icon={<Settings2 className="h-4 w-4" />}
            title="No custom attributes defined"
            description="Define typed fields like plan, renewal date or account tier — they show up in contact forms, CSV imports and segments."
            action={
              canWrite ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setEditing(null)
                    setEditorOpen(true)
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Create the first attribute
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-border/70">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border/70 bg-muted/50">
                <tr>
                  <th className="px-3 py-2 font-medium text-subtle-foreground">Name</th>
                  <th className="px-3 py-2 font-medium text-subtle-foreground">Key</th>
                  <th className="px-3 py-2 font-medium text-subtle-foreground">Scope</th>
                  <th className="px-3 py-2 font-medium text-subtle-foreground">Type</th>
                  <th className="px-3 py-2 font-medium text-subtle-foreground">Required</th>
                  {canWrite ? (
                    <th className="px-3 py-2 text-right font-medium text-subtle-foreground">
                      Actions
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {attributes.map((attribute) => (
                  <tr key={attribute.id} className="bg-card/40">
                    <td className="px-3 py-2">
                      <div>
                        <p className="font-medium text-foreground">{attribute.displayName}</p>
                        {attribute.description ? (
                          <p className="type-micro text-subtle-foreground">
                            {attribute.description}
                          </p>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono type-micro text-muted-foreground">
                      {attribute.key}
                    </td>
                    <td className="px-3 py-2">
                      <Badge className="capitalize">{attribute.scope}</Badge>
                    </td>
                    <td className="px-3 py-2 capitalize text-foreground">
                      {attribute.dataType}
                      {attribute.dataType === 'list' && attribute.options.length > 0 ? (
                        <span className="type-micro text-subtle-foreground">
                          {' '}
                          ({attribute.options.length} options)
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {attribute.required ? 'Yes' : 'No'}
                    </td>
                    {canWrite ? (
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(attribute)
                              setEditorOpen(true)
                            }}
                            className="cursor-pointer rounded p-1 text-subtle-foreground transition-colors hover:text-foreground"
                            aria-label={`Edit ${attribute.displayName}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteMutation.mutate(attribute.id)}
                            className="cursor-pointer rounded p-1 text-subtle-foreground transition-colors hover:text-destructive"
                            aria-label={`Delete ${attribute.displayName}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editorOpen ? (
        <AttributeEditorDialog
          workspaceId={workspaceId}
          attribute={editing}
          onClose={() => setEditorOpen(false)}
        />
      ) : null}
    </PageShell>
  )
}

function AttributeEditorDialog({
  workspaceId,
  attribute,
  onClose
}: {
  workspaceId: string
  attribute: CustomAttributeDefinitionDto | null
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [scope, setScope] = useState(attribute?.scope ?? 'contact')
  const [key, setKey] = useState(attribute?.key ?? '')
  const [displayName, setDisplayName] = useState(attribute?.displayName ?? '')
  const [dataType, setDataType] = useState(attribute?.dataType ?? 'text')
  const [optionsText, setOptionsText] = useState((attribute?.options ?? []).join('\n'))
  const [description, setDescription] = useState(attribute?.description ?? '')
  const [required, setRequired] = useState(attribute?.required ?? false)

  const saveMutation = useMutation({
    mutationFn: (input: UpsertCustomAttributeInput) =>
      attribute
        ? updateCustomAttribute({ workspaceId, attributeId: attribute.id, data: input })
        : createCustomAttribute({ workspaceId, data: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['custom-attributes', workspaceId] })
      toast.success(attribute ? 'Attribute updated' : 'Attribute created')
      onClose()
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : 'Failed to save attribute')
  })

  return (
    <Dialog
      open
      onClose={onClose}
      title={attribute ? 'Edit attribute' : 'New attribute'}
      description="The key is immutable after creation since stored values reference it."
      maxWidth="lg"
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          const options = optionsText
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
          saveMutation.mutate({
            scope: scope as UpsertCustomAttributeInput['scope'],
            key: key.trim(),
            displayName: displayName.trim(),
            dataType: dataType as UpsertCustomAttributeInput['dataType'],
            options,
            description: description.trim() || null,
            required
          })
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="attr-display-name" className="text-xs font-medium text-foreground">
              Display name
            </label>
            <Input
              id="attr-display-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Plan tier"
              required
              maxLength={120}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="attr-key" className="text-xs font-medium text-foreground">
              Key
            </label>
            <Input
              id="attr-key"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="plan_tier"
              required
              disabled={Boolean(attribute)}
              maxLength={64}
              className="font-mono"
            />
            <p className="type-micro text-subtle-foreground">
              snake_case — lowercase letters, digits, underscores.
            </p>
          </div>
          <div className="space-y-1">
            <label htmlFor="attr-scope" className="text-xs font-medium text-foreground">
              Scope
            </label>
            <Select
              id="attr-scope"
              value={scope}
              onChange={(e) => setScope(e.target.value as typeof scope)}
              disabled={Boolean(attribute)}
            >
              {SCOPES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <label htmlFor="attr-data-type" className="text-xs font-medium text-foreground">
              Data type
            </label>
            <Select
              id="attr-data-type"
              value={dataType}
              onChange={(e) => setDataType(e.target.value as typeof dataType)}
            >
              {DATA_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {dataType === 'list' ? (
          <div className="space-y-1">
            <label htmlFor="attr-options" className="text-xs font-medium text-foreground">
              Options (one per line)
            </label>
            <Textarea
              id="attr-options"
              value={optionsText}
              onChange={(e) => setOptionsText(e.target.value)}
              rows={4}
              placeholder={'free\npro\nenterprise'}
            />
          </div>
        ) : null}

        <div className="space-y-1">
          <label htmlFor="attr-description" className="text-xs font-medium text-foreground">
            Description
          </label>
          <Input
            id="attr-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Shown as a hint next to the field"
            maxLength={500}
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={required}
            onChange={(e) => setRequired(e.target.checked)}
            className="h-3.5 w-3.5 accent-primary"
          />
          Required when creating new records
        </label>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={!displayName.trim() || !key.trim() || saveMutation.isPending}
          >
            {saveMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {attribute ? 'Save changes' : 'Create attribute'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
