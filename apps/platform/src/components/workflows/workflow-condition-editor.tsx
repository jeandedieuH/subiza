import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type {
  WorkflowConditionLeaf,
  WorkflowConditionNode,
  WorkflowConditionOperator
} from '@subiza/shared'
import {
  CONVERSATION_CHANNEL_VALUES,
  CONVERSATION_PRIORITY_VALUES,
  CONVERSATION_STATUS_VALUES,
  WORKFLOW_CONDITION_OPERATOR_VALUES
} from '@subiza/shared'
import { Plus, Sparkles, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'

export const WORKFLOW_FIELD_PRESETS: ReadonlyArray<{
  path: string
  label: MessageDescriptor
}> = [
  { path: 'conversation.channel', label: msg`Conversation channel` },
  { path: 'conversation.priority', label: msg`Conversation priority` },
  { path: 'conversation.status', label: msg`Conversation status` },
  { path: 'conversation.tags', label: msg`Conversation tags` },
  { path: 'conversation.subject', label: msg`Conversation subject` },
  { path: 'event.body', label: msg`Message body` },
  { path: 'event.actorType', label: msg`Message sender type` },
  { path: 'contact.email', label: msg`Contact email` },
  { path: 'contact.locale', label: msg`Contact locale` },
  { path: 'contact.attributes.plan', label: msg`Contact attribute (plan)` },
  { path: 'trigger.manualMacro', label: msg`Manual macro title` },
  { path: 'ai.handoffReason', label: msg`AI handoff reason` }
]

const OPERATOR_LABELS: Record<WorkflowConditionOperator, MessageDescriptor> = {
  equals: msg({ message: 'equals', comment: 'Condition operator: exact equality' }),
  not_equals: msg({ message: 'does not equal', comment: 'Condition operator: inequality' }),
  contains: msg({
    message: 'contains',
    comment: 'Condition operator: substring or array contains'
  }),
  not_contains: msg({
    message: 'does not contain',
    comment: 'Condition operator: negated contains'
  }),
  in: msg({ message: 'is one of', comment: 'Condition operator: value in list' }),
  not_in: msg({ message: 'is not one of', comment: 'Condition operator: value not in list' }),
  exists: msg({ message: 'is set', comment: 'Condition operator: field exists' }),
  not_exists: msg({ message: 'is empty', comment: 'Condition operator: field missing' }),
  gt: msg({ message: '>', comment: 'Condition operator: greater than' }),
  gte: msg({ message: '>=', comment: 'Condition operator: greater than or equal' }),
  lt: msg({ message: '<', comment: 'Condition operator: less than' }),
  lte: msg({ message: '<=', comment: 'Condition operator: less than or equal' }),
  matches: msg({
    message: 'matches regex',
    comment: 'Condition operator: regular expression match'
  }),
  ai_detects: msg({ message: 'AI detects', comment: 'Condition operator: LLM detects predicate' }),
  ai_not_detects: msg({
    message: 'AI does not detect',
    comment: 'Condition operator: LLM does not detect predicate'
  })
}

const NUMERIC_OPERATORS = new Set<WorkflowConditionOperator>(['gt', 'gte', 'lt', 'lte'])
const LIST_OPERATORS = new Set<WorkflowConditionOperator>(['in', 'not_in'])
const VALUELESS_OPERATORS = new Set<WorkflowConditionOperator>(['exists', 'not_exists'])

function isLeaf(node: WorkflowConditionNode): node is WorkflowConditionLeaf {
  return 'field' in node && 'op' in node
}

interface FlatConditionGroup {
  mode: 'all' | 'any'
  rules: WorkflowConditionLeaf[]
}

/**
 * Extracts an editable flat ALL/ANY rule list from a condition AST.
 * Returns null if the AST contains nested sub-groups or `not` clauses so the
 * visual editor preserves them rather than silently overwriting custom YAML.
 */
function toFlatGroup(node: WorkflowConditionNode | undefined | null): FlatConditionGroup | null {
  if (!node) return { mode: 'all', rules: [] }
  if (isLeaf(node)) return { mode: 'all', rules: [node] }
  if (node.not || (node.all && node.any)) return null
  if (node.all?.every(isLeaf)) return { mode: 'all', rules: node.all }
  if (node.any?.every(isLeaf)) return { mode: 'any', rules: node.any }
  return null
}

function fromFlatGroup(group: FlatConditionGroup): WorkflowConditionNode | undefined {
  if (group.rules.length === 0) return undefined
  if (group.rules.length === 1 && group.mode === 'all') return group.rules[0]
  return group.mode === 'all' ? { all: group.rules } : { any: group.rules }
}

function parseConditionValue(op: WorkflowConditionOperator, raw: string): unknown {
  if (VALUELESS_OPERATORS.has(op)) return undefined
  if (LIST_OPERATORS.has(op)) {
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  }
  if (NUMERIC_OPERATORS.has(op)) {
    if (raw.trim() === '') return ''
    const num = Number(raw)
    return Number.isFinite(num) ? num : raw
  }
  return raw
}

function formatConditionValue(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ')
  if (value === undefined || value === null) return ''
  return String(value)
}

function getKnownOptionsForField(field: string): readonly string[] | null {
  if (field === 'conversation.priority') return CONVERSATION_PRIORITY_VALUES
  if (field === 'conversation.status') return CONVERSATION_STATUS_VALUES
  if (field === 'conversation.channel') return CONVERSATION_CHANNEL_VALUES
  if (field === 'event.actorType') return ['contact', 'agent', 'ai_agent', 'system']
  return null
}

export interface WorkflowConditionEditorProps {
  value: WorkflowConditionNode | undefined | null
  onChange: (next: WorkflowConditionNode | undefined) => void
  compact?: boolean
  required?: boolean
  defaultField?: string
  defaultValue?: string
  onOpenYaml?: () => void
}

/**
 * Visual multi-rule condition group editor supporting ALL/ANY matching, smart
 * field presets, and operator-aware typed values (arrays for `in`, numbers for `gt`).
 */
export function WorkflowConditionEditor({
  value,
  onChange,
  compact = false,
  required = false,
  defaultField = 'conversation.priority',
  defaultValue = 'urgent',
  onOpenYaml
}: WorkflowConditionEditorProps) {
  const { t } = useLingui()
  const flat = toFlatGroup(value)

  if (!flat) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning-subtle/30 px-2.5 py-2 text-xs">
        <span className="text-foreground">
          <Trans>Nested or negated YAML condition preserved</Trans>
        </span>
        {onOpenYaml ? (
          <Button type="button" variant="secondary" size="xs" onClick={onOpenYaml}>
            <Trans>Edit in YAML</Trans>
          </Button>
        ) : (
          <Badge tone="warning">YAML</Badge>
        )}
      </div>
    )
  }

  function updateRule(index: number, patch: Partial<WorkflowConditionLeaf>) {
    if (!flat) return
    const nextRules = flat.rules.map((rule, i) => {
      if (i !== index) return rule
      const updated = { ...rule, ...patch }
      if (VALUELESS_OPERATORS.has(updated.op)) {
        const { value: _ignored, ...withoutValue } = updated
        return withoutValue
      }
      if (patch.op && LIST_OPERATORS.has(patch.op) && !Array.isArray(updated.value)) {
        return {
          ...updated,
          value: parseConditionValue(patch.op, formatConditionValue(updated.value))
        }
      }
      if (patch.op && NUMERIC_OPERATORS.has(patch.op) && typeof updated.value !== 'number') {
        return {
          ...updated,
          value: parseConditionValue(patch.op, formatConditionValue(updated.value))
        }
      }
      return updated
    })
    onChange(fromFlatGroup({ ...flat, rules: nextRules }))
  }

  function addRule() {
    if (!flat) return
    onChange(
      fromFlatGroup({
        ...flat,
        rules: [...flat.rules, { field: defaultField, op: 'equals', value: defaultValue }]
      })
    )
  }

  function removeRule(index: number) {
    if (!flat) return
    const nextRules = flat.rules.filter((_, i) => i !== index)
    if (required && nextRules.length === 0) return
    onChange(fromFlatGroup({ ...flat, rules: nextRules }))
  }

  const fieldListId = `wf-field-presets-${compact ? 'compact' : 'full'}`
  const sizeClass = compact ? 'h-7 text-[11px]' : 'h-8 text-xs'

  return (
    <div className="space-y-2">
      <datalist id={fieldListId}>
        {WORKFLOW_FIELD_PRESETS.map((preset) => (
          <option key={preset.path} value={preset.path}>
            {t(preset.label)}
          </option>
        ))}
      </datalist>

      {flat.rules.length > 1 ? (
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span>
            <Trans comment="Prefix before ALL/ANY match selector">Match</Trans>
          </span>
          <div className="inline-flex rounded-md border border-border bg-background p-0.5">
            {(['all', 'any'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onChange(fromFlatGroup({ ...flat, mode }))}
                className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  flat.mode === mode
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {mode === 'all' ? (
                  <Trans comment="Boolean AND condition toggle">All (AND)</Trans>
                ) : (
                  <Trans comment="Boolean OR condition toggle">Any (OR)</Trans>
                )}
              </button>
            ))}
          </div>
          <span>
            <Trans comment="Suffix after ALL/ANY match selector">of these rules</Trans>
          </span>
        </div>
      ) : null}

      {flat.rules.map((rule, index) => {
        const knownOptions = getKnownOptionsForField(rule.field)
        const showSelectValue = knownOptions && (rule.op === 'equals' || rule.op === 'not_equals')
        const hideValue = VALUELESS_OPERATORS.has(rule.op)
        const isAiOp = rule.op === 'ai_detects' || rule.op === 'ai_not_detects'

        return (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: Condition rows are edited in-place without server IDs.
            key={`${rule.field}-${index}`}
            className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap"
          >
            <Input
              list={fieldListId}
              aria-label={t`Condition field`}
              value={rule.field}
              onChange={(e) => {
                const nextField = e.target.value
                const opts = getKnownOptionsForField(nextField)
                updateRule(index, {
                  field: nextField,
                  ...(opts && !opts.includes(String(rule.value ?? '')) ? { value: opts[0] } : {})
                })
              }}
              placeholder="conversation.priority"
              className={`min-w-0 flex-1 font-mono ${sizeClass}`}
            />
            <Select
              aria-label={t`Condition operator`}
              value={rule.op}
              onChange={(e) =>
                updateRule(index, { op: e.target.value as WorkflowConditionOperator })
              }
              className={`w-36 shrink-0 ${sizeClass}`}
            >
              {WORKFLOW_CONDITION_OPERATOR_VALUES.map((op) => (
                <option key={op} value={op}>
                  {t(OPERATOR_LABELS[op])}
                </option>
              ))}
            </Select>
            {!hideValue ? (
              showSelectValue ? (
                <Select
                  aria-label={t`Condition value`}
                  value={formatConditionValue(rule.value)}
                  onChange={(e) => updateRule(index, { value: e.target.value })}
                  className={`min-w-0 flex-1 ${sizeClass}`}
                >
                  {knownOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </Select>
              ) : (
                <div className="relative min-w-0 flex-1">
                  {isAiOp ? (
                    <Sparkles className="pointer-events-none absolute start-2 top-1/2 h-3 w-3 -translate-y-1/2 text-primary-text" />
                  ) : null}
                  <Input
                    aria-label={t`Condition value`}
                    type={NUMERIC_OPERATORS.has(rule.op) ? 'number' : 'text'}
                    value={formatConditionValue(rule.value)}
                    onChange={(e) =>
                      updateRule(index, { value: parseConditionValue(rule.op, e.target.value) })
                    }
                    placeholder={
                      isAiOp
                        ? t`e.g. refund or billing dispute`
                        : LIST_OPERATORS.has(rule.op)
                          ? t`widget, email`
                          : t`Value`
                    }
                    className={`${sizeClass} ${isAiOp ? 'ps-6' : ''}`}
                  />
                </div>
              )
            ) : null}
            {!required || flat.rules.length > 1 ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t`Remove condition`}
                onClick={() => removeRule(index)}
                className="h-7 w-7 shrink-0 text-subtle-foreground hover:text-destructive"
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            ) : null}
          </div>
        )
      })}

      <div className="flex items-center gap-2">
        <Button type="button" variant="secondary" size="xs" onClick={addRule}>
          <Plus className="h-3 w-3" />
          {flat.rules.length === 0 ? (
            <Trans>Add condition</Trans>
          ) : (
            <Trans>Add another condition</Trans>
          )}
        </Button>
        {flat.rules.length === 0 && !required ? (
          <span className="text-[11px] text-subtle-foreground">
            <Trans>Runs on every matching trigger event</Trans>
          </span>
        ) : null}
      </div>
    </div>
  )
}
