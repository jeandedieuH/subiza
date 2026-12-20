import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Plural, Trans, useLingui } from '@lingui/react/macro'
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

const DATA_TYPES: ReadonlyArray<{
  value: UpsertCustomAttributeInput['dataType']
  label: MessageDescriptor
}> = [
  { value: 'text', label: msg({ message: 'Text', comment: 'Custom attribute data type option' }) },
  {
    value: 'number',
    label: msg({ message: 'Number', comment: 'Custom attribute data type option' })
  },
  { value: 'date', label: msg({ message: 'Date', comment: 'Custom attribute data type option' }) },
  {
    value: 'boolean',
    label: msg({ message: 'Boolean (yes/no)', comment: 'Custom attribute data type option' })
  },
  {
    value: 'list',
    label: msg({ message: 'List (one of)', comment: 'Custom attribute data type option' })
  },
  {
    value: 'link',
    label: msg({ message: 'Link (URL)', comment: 'Custom attribute data type option' })
  }
]

const SCOPES: ReadonlyArray<{
  value: UpsertCustomAttributeInput['scope']
  label: MessageDescriptor
}> = [
  {
    value: 'contact',
    label: msg({ message: 'Contact', comment: 'Custom attribute scope option' })
  },
  {
    value: 'company',
    label: msg({ message: 'Company', comment: 'Custom attribute scope option' })
  },
  {
    value: 'conversation',
    label: msg({ message: 'Conversation', comment: 'Custom attribute scope option' })
  }
]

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
  const { t } = useLingui()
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
      toast.success(t`Attribute deleted`)
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : t`Failed to delete attribute`)
  })

  const attributes = attributesQuery.data?.attributes ?? []

  return (
    <PageShell>
      <PageHeader
        title={t`Custom Attributes`}
        description={t`Typed fields stored on contacts, companies and conversations — validated on every write.`}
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
              <Plus className="h-3.5 w-3.5" /> <Trans>New attribute</Trans>
            </Button>
          ) : undefined
        }
      />

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        {attributesQuery.isLoading ? (
          <p className="type-micro text-subtle-foreground">
            <Trans>Loading attributes…</Trans>
          </p>
        ) : attributes.length === 0 ? (
          <EmptyState
            icon={<Settings2 className="h-4 w-4" />}
            title={t`No custom attributes defined`}
            description={t`Define typed fields like plan, renewal date or account tier — they show up in contact forms, CSV imports and segments.`}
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
                  <Plus className="h-3.5 w-3.5" /> <Trans>Create the first attribute</Trans>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-border/70">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border/70 bg-muted/50">
                <tr>
                  <th className="px-3 py-2 font-medium text-subtle-foreground">
                    <Trans comment="Custom attributes table column header for display name">
                      Name
                    </Trans>
                  </th>
                  <th className="px-3 py-2 font-medium text-subtle-foreground">
                    <Trans comment="Custom attributes table column header for attribute key">
                      Key
                    </Trans>
                  </th>
                  <th className="px-3 py-2 font-medium text-subtle-foreground">
                    <Trans comment="Custom attributes table column header for record scope">
                      Scope
                    </Trans>
                  </th>
                  <th className="px-3 py-2 font-medium text-subtle-foreground">
                    <Trans comment="Custom attributes table column header for data type">
                      Type
                    </Trans>
                  </th>
                  <th className="px-3 py-2 font-medium text-subtle-foreground">
                    <Trans comment="Custom attributes table column header for required flag">
                      Required
                    </Trans>
                  </th>
                  {canWrite ? (
                    <th className="px-3 py-2 text-right font-medium text-subtle-foreground">
                      <Trans comment="Custom attributes table column header for row actions">
                        Actions
                      </Trans>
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
                          (
                          <Plural
                            value={attribute.options.length}
                            one="# option"
                            other="# options"
                            comment="Count of allowed options for a list custom attribute"
                          />
                          )
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {attribute.required ? (
                        <Trans comment="Table value indicating custom attribute is required">
                          Yes
                        </Trans>
                      ) : (
                        <Trans comment="Table value indicating custom attribute is optional">
                          No
                        </Trans>
                      )}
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
                            aria-label={t({
                              message: `Edit ${attribute.displayName}`,
                              comment: 'Aria label for button that edits a custom attribute'
                            })}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteMutation.mutate(attribute.id)}
                            className="cursor-pointer rounded p-1 text-subtle-foreground transition-colors hover:text-destructive"
                            aria-label={t({
                              message: `Delete ${attribute.displayName}`,
                              comment: 'Aria label for button that deletes a custom attribute'
                            })}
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
  const { t } = useLingui()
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
      toast.success(attribute ? t`Attribute updated` : t`Attribute created`)
      onClose()
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : t`Failed to save attribute`)
  })

  return (
    <Dialog
      open
      onClose={onClose}
      title={attribute ? t`Edit attribute` : t`New attribute`}
      description={t`The key is immutable after creation since stored values reference it.`}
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
              <Trans>Display name</Trans>
            </label>
            <Input
              id="attr-display-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={t({
                message: 'Plan tier',
                comment: 'Example custom attribute display name placeholder'
              })}
              required
              maxLength={120}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="attr-key" className="text-xs font-medium text-foreground">
              <Trans comment="Input label for custom attribute identifier key">Key</Trans>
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
              <Trans>snake_case — lowercase letters, digits, underscores.</Trans>
            </p>
          </div>
          <div className="space-y-1">
            <label htmlFor="attr-scope" className="text-xs font-medium text-foreground">
              <Trans comment="Select label for custom attribute record scope">Scope</Trans>
            </label>
            <Select
              id="attr-scope"
              value={scope}
              onChange={(e) => setScope(e.target.value as typeof scope)}
              disabled={Boolean(attribute)}
            >
              {SCOPES.map((s) => (
                <option key={s.value} value={s.value}>
                  {t(s.label)}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <label htmlFor="attr-data-type" className="text-xs font-medium text-foreground">
              <Trans>Data type</Trans>
            </label>
            <Select
              id="attr-data-type"
              value={dataType}
              onChange={(e) => setDataType(e.target.value as typeof dataType)}
            >
              {DATA_TYPES.map((typeOption) => (
                <option key={typeOption.value} value={typeOption.value}>
                  {t(typeOption.label)}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {dataType === 'list' ? (
          <div className="space-y-1">
            <label htmlFor="attr-options" className="text-xs font-medium text-foreground">
              <Trans>Options (one per line)</Trans>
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
            <Trans comment="Input label for custom attribute description">Description</Trans>
          </label>
          <Input
            id="attr-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t`Shown as a hint next to the field`}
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
          <Trans>Required when creating new records</Trans>
        </label>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            <Trans comment="Cancel button in custom attribute dialog">Cancel</Trans>
          </Button>
          <Button
            type="submit"
            disabled={!displayName.trim() || !key.trim() || saveMutation.isPending}
          >
            {saveMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {attribute ? <Trans>Save changes</Trans> : <Trans>Create attribute</Trans>}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
