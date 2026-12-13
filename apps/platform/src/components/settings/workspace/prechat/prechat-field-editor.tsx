import type { CustomAttributeDefinitionDto, PrechatWorkspaceField } from '@subiza/shared'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

export interface PrechatFieldDraft {
  id: string
  key: string
  keyManuallyEdited: boolean
  label: string
  type: PrechatWorkspaceField['type']
  required: boolean
  placeholder: string
  helpText: string
  optionsText: string
  attributeKey: string
}

const FIELD_TYPE_LABELS: Record<PrechatWorkspaceField['type'], string> = {
  text: 'Short text',
  email: 'Email',
  phone: 'Phone',
  textarea: 'Long text',
  select: 'Dropdown'
}

export function slugifyFieldKey(label: string): string {
  const cleaned = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (!cleaned) return 'field'
  return /^[a-z]/.test(cleaned) ? cleaned.slice(0, 60) : `f_${cleaned}`.slice(0, 60)
}

export function parseSelectOptions(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 30)
}

export function toFieldDraft(
  field: NonNullable<PrechatWorkspaceField>,
  index: number
): PrechatFieldDraft {
  return {
    id: `${field.key}-${index}`,
    key: field.key,
    keyManuallyEdited: true,
    label: field.label,
    type: field.type,
    required: Boolean(field.required),
    placeholder: field.placeholder ?? '',
    helpText: field.helpText ?? '',
    optionsText: (field.options ?? []).join(', '),
    attributeKey: field.attributeKey ?? ''
  }
}

export function fromFieldDraft(draft: PrechatFieldDraft): PrechatWorkspaceField {
  const options = draft.type === 'select' ? parseSelectOptions(draft.optionsText) : undefined
  return {
    key: draft.key.trim(),
    label: draft.label.trim(),
    type: draft.type,
    ...(draft.required ? { required: true } : {}),
    ...(draft.placeholder.trim() ? { placeholder: draft.placeholder.trim() } : {}),
    ...(draft.helpText.trim() ? { helpText: draft.helpText.trim() } : {}),
    ...(options && options.length > 0 ? { options } : {}),
    ...(draft.attributeKey.trim() ? { attributeKey: draft.attributeKey.trim() } : {})
  }
}

export interface PrechatFieldEditorProps {
  fields: PrechatFieldDraft[]
  contactAttributes: CustomAttributeDefinitionDto[]
  disabled: boolean
  onChange: (next: PrechatFieldDraft[]) => void
}

/** Custom pre-chat field builder with CRM attribute mapping and reordering. */
export function PrechatFieldEditor({
  fields,
  contactAttributes,
  disabled,
  onChange
}: PrechatFieldEditorProps) {
  function handleAdd() {
    const nextIndex = fields.length + 1
    onChange([
      ...fields,
      {
        id: `new-${Date.now()}-${nextIndex}`,
        key: `custom_field_${nextIndex}`,
        keyManuallyEdited: false,
        label: '',
        type: 'text',
        required: false,
        placeholder: '',
        helpText: '',
        optionsText: '',
        attributeKey: ''
      }
    ])
  }

  function updateAt(index: number, patch: Partial<PrechatFieldDraft>) {
    onChange(
      fields.map((item, idx) => {
        if (idx !== index) return item
        const merged = { ...item, ...patch }
        if (patch.label !== undefined && !item.keyManuallyEdited) {
          merged.key = slugifyFieldKey(patch.label) || `custom_field_${idx + 1}`
        }
        return merged
      })
    )
  }

  function move(index: number, delta: -1 | 1) {
    const target = index + delta
    if (target < 0 || target >= fields.length) return
    const copy = [...fields]
    const current = copy[index]
    const swapped = copy[target]
    if (!current || !swapped) return
    copy[index] = swapped
    copy[target] = current
    onChange(copy)
  }

  function removeAt(index: number) {
    onChange(fields.filter((_, idx) => idx !== index))
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-foreground">Custom Fields ({fields.length}/20)</p>
          <p className="text-xs text-subtle-foreground">
            Submitted values are saved onto the CRM contact&apos;s custom attributes.
          </p>
        </div>
        {!disabled ? (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={fields.length >= 20}
            onClick={handleAdd}
          >
            <Plus className="h-3.5 w-3.5" />
            Add field
          </Button>
        ) : null}
      </div>

      {fields.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border/80 bg-background/40 px-4 py-5 text-center text-xs text-subtle-foreground">
          No custom fields configured. Only the standard Name and Email fields will be shown.
        </div>
      ) : (
        <div className="space-y-3">
          {fields.map((field, index) => (
            <div
              key={field.id}
              className="space-y-3 rounded-xl border border-border/80 bg-background/50 p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge pill tone="neutral">
                    #{index + 1}
                  </Badge>
                  <span className="text-xs font-medium text-foreground">
                    {field.label.trim() || 'Untitled field'}
                  </span>
                  <span className="font-mono text-[11px] text-subtle-foreground">
                    {field.key || '—'}
                  </span>
                </div>
                {!disabled ? (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      aria-label="Move field up"
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      aria-label="Move field down"
                      disabled={index === fields.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      aria-label="Remove field"
                      onClick={() => removeAt(index)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : null}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor={`pf-label-${field.id}`}>Label</Label>
                  <Input
                    id={`pf-label-${field.id}`}
                    disabled={disabled}
                    maxLength={120}
                    placeholder="e.g. Company name"
                    value={field.label}
                    onChange={(e) => updateAt(index, { label: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`pf-key-${field.id}`}>Key</Label>
                  <Input
                    id={`pf-key-${field.id}`}
                    disabled={disabled}
                    maxLength={60}
                    placeholder="company_name"
                    className="font-mono"
                    value={field.key}
                    onChange={(e) =>
                      updateAt(index, {
                        key: e.target.value,
                        keyManuallyEdited: e.target.value.trim().length > 0
                      })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`pf-type-${field.id}`}>Field type</Label>
                  <Select
                    id={`pf-type-${field.id}`}
                    disabled={disabled}
                    value={field.type}
                    onChange={(e) =>
                      updateAt(index, {
                        type: e.target.value as PrechatWorkspaceField['type']
                      })
                    }
                  >
                    {(Object.keys(FIELD_TYPE_LABELS) as Array<PrechatWorkspaceField['type']>).map(
                      (type) => (
                        <option key={type} value={type}>
                          {FIELD_TYPE_LABELS[type]}
                        </option>
                      )
                    )}
                  </Select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor={`pf-placeholder-${field.id}`}>Placeholder</Label>
                  <Input
                    id={`pf-placeholder-${field.id}`}
                    disabled={disabled}
                    maxLength={120}
                    placeholder="Optional hint inside input"
                    value={field.placeholder}
                    onChange={(e) => updateAt(index, { placeholder: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`pf-help-${field.id}`}>Helper text</Label>
                  <Input
                    id={`pf-help-${field.id}`}
                    disabled={disabled}
                    maxLength={160}
                    placeholder="Optional note below input"
                    value={field.helpText}
                    onChange={(e) => updateAt(index, { helpText: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`pf-attr-${field.id}`}>CRM contact attribute</Label>
                  <Select
                    id={`pf-attr-${field.id}`}
                    disabled={disabled}
                    value={field.attributeKey}
                    onChange={(e) => updateAt(index, { attributeKey: e.target.value })}
                  >
                    <option value="">Use field key ({field.key || 'auto'})</option>
                    {contactAttributes.map((attr) => (
                      <option key={attr.id} value={attr.key}>
                        {attr.displayName} ({attr.key})
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {field.type === 'select' ? (
                <div className="space-y-1">
                  <Label htmlFor={`pf-options-${field.id}`}>
                    Dropdown options (comma or newline separated)
                  </Label>
                  <Input
                    id={`pf-options-${field.id}`}
                    disabled={disabled}
                    placeholder="Sales, Billing, Technical Support"
                    value={field.optionsText}
                    onChange={(e) => updateAt(index, { optionsText: e.target.value })}
                  />
                </div>
              ) : null}

              <div className="flex items-center justify-between pt-0.5">
                <span className="text-xs text-subtle-foreground">
                  Required only if visitor submits the form (skipping stays allowed)
                </span>
                <div className="flex items-center gap-2">
                  <Label htmlFor={`pf-req-${field.id}`} className="mb-0 cursor-pointer">
                    Required
                  </Label>
                  <Switch
                    id={`pf-req-${field.id}`}
                    checked={field.required}
                    disabled={disabled}
                    onCheckedChange={(checked) => updateAt(index, { required: checked })}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
