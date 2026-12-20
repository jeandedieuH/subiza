import { Trans, useLingui } from '@lingui/react/macro'
import type { CustomAttributeDefinitionDto } from '@subiza/shared'
import { X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { cn } from '@/lib/utils'

export interface AttributesEditorProps {
  definitions: CustomAttributeDefinitionDto[]
  values: Record<string, unknown>
  onChange: (values: Record<string, unknown>) => void
  disabled?: boolean
  className?: string
}

/**
 * Renders one typed input per defined custom attribute. Values are keyed by the
 * attribute key and typed per the definition: text/number/date/boolean/list/link.
 * Clearing a field removes the key so the payload stays sparse.
 */
export function AttributesEditor({
  definitions,
  values,
  onChange,
  disabled,
  className
}: AttributesEditorProps) {
  if (definitions.length === 0) return null

  function setValue(key: string, value: unknown) {
    const next = { ...values }
    if (value === undefined || value === '') delete next[key]
    else next[key] = value
    onChange(next)
  }

  return (
    <div className={cn('space-y-3', className)}>
      {definitions.map((definition) => {
        const raw = values[definition.key]
        return (
          <div key={definition.id} className="space-y-1">
            <label
              htmlFor={`attr-${definition.key}`}
              className="flex items-center gap-1.5 text-xs font-medium text-foreground"
            >
              {definition.displayName}
              {definition.required ? <span className="text-destructive">*</span> : null}
              {definition.description ? (
                <span className="font-normal text-subtle-foreground" title={definition.description}>
                  (?)
                </span>
              ) : null}
            </label>
            <AttributeInput
              definition={definition}
              value={raw}
              disabled={disabled}
              onChange={(value) => setValue(definition.key, value)}
            />
          </div>
        )
      })}
    </div>
  )
}

function AttributeInput({
  definition,
  value,
  disabled,
  onChange
}: {
  definition: CustomAttributeDefinitionDto
  value: unknown
  disabled?: boolean | undefined
  onChange: (value: unknown) => void
}) {
  const { t } = useLingui()
  const id = `attr-${definition.key}`

  switch (definition.dataType) {
    case 'boolean':
      return (
        <Select
          id={id}
          disabled={disabled}
          value={value === true ? 'true' : value === false ? 'false' : ''}
          onChange={(e) => {
            const v = e.target.value
            onChange(v === '' ? undefined : v === 'true')
          }}
        >
          <option value="">—</option>
          <option value="true">
            {t({ message: 'Yes', comment: 'Boolean custom attribute option meaning true' })}
          </option>
          <option value="false">
            {t({ message: 'No', comment: 'Boolean custom attribute option meaning false' })}
          </option>
        </Select>
      )
    case 'list':
      return (
        <Select
          id={id}
          disabled={disabled}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value || undefined)}
        >
          <option value="">—</option>
          {definition.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </Select>
      )
    case 'number':
      return (
        <Input
          id={id}
          type="number"
          disabled={disabled}
          value={typeof value === 'number' ? String(value) : ''}
          onChange={(e) => {
            const v = e.target.value
            onChange(v === '' ? undefined : Number(v))
          }}
        />
      )
    case 'date':
      return (
        <Input
          id={id}
          type="date"
          disabled={disabled}
          value={typeof value === 'string' ? value.slice(0, 10) : ''}
          onChange={(e) => onChange(e.target.value || undefined)}
        />
      )
    case 'link':
      return (
        <Input
          id={id}
          type="url"
          placeholder="https://…"
          disabled={disabled}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value || undefined)}
        />
      )
    default:
      return (
        <Input
          id={id}
          type="text"
          disabled={disabled}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value || undefined)}
        />
      )
  }
}

/** Compact read-only rendering of attribute values for detail views. */
export function AttributeValueBadges({
  definitions,
  values
}: {
  definitions: CustomAttributeDefinitionDto[]
  values: Record<string, unknown>
}) {
  const { t } = useLingui()
  const defined = definitions.filter((d) => values[d.key] !== undefined && values[d.key] !== null)
  if (defined.length === 0) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {defined.map((definition) => {
        const raw = values[definition.key]
        const display =
          raw === true
            ? t({ message: 'Yes', comment: 'Boolean custom attribute value meaning true' })
            : raw === false
              ? t({ message: 'No', comment: 'Boolean custom attribute value meaning false' })
              : typeof raw === 'string'
                ? raw
                : String(raw)
        return (
          <span
            key={definition.id}
            className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/60 px-1.5 py-0.5 type-micro text-foreground"
            title={definition.description ?? definition.displayName}
          >
            <span className="text-subtle-foreground">{definition.displayName}:</span>
            <span className="max-w-40 truncate">{display}</span>
          </span>
        )
      })}
    </div>
  )
}

/** Free-form attributes editor for keys without definitions (JSON rows). */
export function FreeformAttributesEditor({
  values,
  definitionKeys,
  onChange,
  disabled
}: {
  values: Record<string, unknown>
  definitionKeys: Set<string>
  onChange: (values: Record<string, unknown>) => void
  disabled?: boolean | undefined
}) {
  const { t } = useLingui()
  const freeKeys = Object.keys(values).filter((key) => !definitionKeys.has(key))

  function updateEntry(oldKey: string | null, newKey: string, newValue: string) {
    const next = { ...values }
    if (oldKey && oldKey !== newKey) delete next[oldKey]
    if (newKey.trim()) next[newKey.trim()] = newValue
    onChange(next)
  }

  function removeEntry(key: string) {
    const next = { ...values }
    delete next[key]
    onChange(next)
  }

  return (
    <div className="space-y-2">
      {freeKeys.map((key) => (
        <div key={key} className="flex items-center gap-2">
          <Input
            value={key}
            disabled
            className="w-36 shrink-0 font-mono type-micro"
            aria-label={t({
              message: 'Attribute key',
              comment: 'Accessible label for a custom attribute key input'
            })}
          />
          <Input
            value={
              typeof values[key] === 'string'
                ? (values[key] as string)
                : JSON.stringify(values[key])
            }
            disabled={disabled}
            onChange={(e) => updateEntry(key, key, e.target.value)}
            aria-label={t({
              message: `Value for ${key}`,
              comment: 'Accessible label for a custom attribute value input; key is attribute name'
            })}
          />
          {!disabled ? (
            <button
              type="button"
              onClick={() => removeEntry(key)}
              className="cursor-pointer text-subtle-foreground transition-colors hover:text-destructive"
              aria-label={t({
                message: `Remove ${key}`,
                comment: 'Accessible label for button removing a custom attribute; key is name'
              })}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      ))}
      {!disabled ? (
        <AddFreeformRow onAdd={(key, value) => updateEntry(null, key, value)} existing={values} />
      ) : null}
    </div>
  )
}

function AddFreeformRow({
  onAdd,
  existing
}: {
  onAdd: (key: string, value: string) => void
  existing: Record<string, unknown>
}) {
  const { t } = useLingui()
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        const keyInput = form.elements.namedItem('newKey') as HTMLInputElement
        const valueInput = form.elements.namedItem('newValue') as HTMLInputElement
        const key = keyInput.value.trim()
        if (!key || key in existing) return
        onAdd(key, valueInput.value)
        keyInput.value = ''
        valueInput.value = ''
      }}
    >
      <Input
        name="newKey"
        placeholder={t({
          message: 'key',
          comment: 'Placeholder for new custom attribute key input'
        })}
        className="w-36 shrink-0 font-mono type-micro"
      />
      <Input
        name="newValue"
        placeholder={t({
          message: 'value',
          comment: 'Placeholder for new custom attribute value input'
        })}
      />
      <button
        type="submit"
        className="shrink-0 cursor-pointer rounded-md border border-border/70 px-2 py-1 type-micro text-subtle-foreground transition-colors hover:text-foreground"
      >
        <Trans comment="Button that adds a new free-form custom attribute row">Add</Trans>
      </button>
    </form>
  )
}
