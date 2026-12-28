import { Trans, useLingui } from '@lingui/react/macro'
import {
  normalizeWidgetVisibility,
  type WidgetVisibilityMode,
  type WorkspaceDetail,
  widgetVisibilityPatternSchema
} from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, EyeOff, Plus, X } from 'lucide-react'
import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useState } from 'react'
import { VisibilityUrlTester } from '@/components/settings/workspace/visibility/visibility-url-tester'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { updateWorkspace } from '@/lib/api'
import { toast } from '@/stores/toast-store'

const MAX_VISIBILITY_RULES = 50

export interface WorkspaceWidgetVisibilityCardProps {
  workspace: WorkspaceDetail
  isAdmin: boolean
}

/**
 * Configures page-level visibility rules for the floating live chat launcher
 * (show on all pages, hide on matching pages, or show only on matching pages).
 * Hiding the launcher never disables programmatic `Subiza('open')` triggers.
 */
export function WorkspaceWidgetVisibilityCard({
  workspace,
  isAdmin
}: WorkspaceWidgetVisibilityCardProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()

  const initial = useMemo(
    () => normalizeWidgetVisibility(workspace.settings.widgetVisibility),
    [workspace.settings.widgetVisibility]
  )

  const [mode, setMode] = useState<WidgetVisibilityMode>(initial.mode)
  const [patterns, setPatterns] = useState<string[]>(initial.patterns)
  const [draftRule, setDraftRule] = useState('')
  const [ruleError, setRuleError] = useState<string | null>(null)

  useEffect(() => {
    setMode(initial.mode)
    setPatterns(initial.patterns)
    setDraftRule('')
    setRuleError(null)
  }, [initial])

  const liveConfig = useMemo(() => ({ mode, patterns }), [mode, patterns])

  const hasChanges =
    mode !== initial.mode ||
    patterns.length !== initial.patterns.length ||
    patterns.some((rule, index) => rule !== initial.patterns[index])

  function addPattern(rawValue: string) {
    const trimmed = rawValue.trim()
    if (!trimmed) return

    const parsed = widgetVisibilityPatternSchema.safeParse(trimmed)
    if (!parsed.success) {
      setRuleError(parsed.error.issues[0]?.message ?? t`Enter a valid path or URL rule`)
      return
    }
    if (patterns.length >= MAX_VISIBILITY_RULES) {
      setRuleError(t`You can configure up to 50 page visibility rules`)
      return
    }
    if (patterns.some((existing) => existing.toLowerCase() === parsed.data.toLowerCase())) {
      setRuleError(t`That page rule is already in the list`)
      return
    }

    setPatterns((prev) => [...prev, parsed.data])
    setDraftRule('')
    setRuleError(null)
  }

  function handleRuleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    addPattern(draftRule)
  }

  function removePattern(index: number) {
    setPatterns((prev) => prev.filter((_, i) => i !== index))
    setRuleError(null)
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      // Include any pending valid text in the rule input on save so admins don't
      // lose a typed pattern if they click Save without pressing Add first.
      let finalPatterns = patterns
      const pending = draftRule.trim()
      if (mode !== 'all' && pending) {
        const parsed = widgetVisibilityPatternSchema.safeParse(pending)
        if (!parsed.success) {
          throw new Error(parsed.error.issues[0]?.message ?? t`Enter a valid path or URL rule`)
        }
        if (
          !finalPatterns.some((existing) => existing.toLowerCase() === parsed.data.toLowerCase())
        ) {
          if (finalPatterns.length >= MAX_VISIBILITY_RULES) {
            throw new Error(t`You can configure up to 50 page visibility rules`)
          }
          finalPatterns = [...finalPatterns, parsed.data]
        }
      }

      return updateWorkspace({
        workspaceId: workspace.id,
        data: {
          settings: {
            widgetVisibility: {
              mode,
              patterns: finalPatterns
            }
          }
        }
      })
    },
    onSuccess: async () => {
      setDraftRule('')
      setRuleError(null)
      toast.success(t`Widget page visibility saved`)
      await queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspace.id] })
    },
    onError: (err) => toast.error(t`Failed to save visibility rules`, err.message)
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    saveMutation.mutate()
  }

  const disabled = !isAdmin || saveMutation.isPending

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <EyeOff className="h-4 w-4 text-primary-text" />
          <Trans>Widget Page Visibility</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>
            Hide the floating chat launcher on specific pages—such as checkout or login—while
            keeping programmatic{' '}
            <code className="font-mono text-foreground">Subiza(&apos;open&apos;)</code> available
            everywhere.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Visibility mode selector */}
          <div className="space-y-2">
            <Label id="ws-visibility-mode-label">
              <Trans comment="Label for the widget page visibility mode radio group">
                Floating Launcher Display
              </Trans>
            </Label>
            <div
              role="radiogroup"
              aria-labelledby="ws-visibility-mode-label"
              className="grid gap-2 sm:grid-cols-3"
            >
              {(
                [
                  {
                    value: 'all',
                    title: t({
                      message: 'Show on all pages',
                      comment: 'Radio option to show the chat widget launcher on every page'
                    }),
                    hint: t({
                      message: 'Default across your site',
                      comment: 'Subtitle under Show on all pages radio option'
                    })
                  },
                  {
                    value: 'exclude',
                    title: t({
                      message: 'Hide on specific pages',
                      comment: 'Radio option to hide the chat widget launcher on matching pages'
                    }),
                    hint: t({
                      message: 'Show everywhere except listed rules',
                      comment: 'Subtitle under Hide on specific pages radio option'
                    })
                  },
                  {
                    value: 'include',
                    title: t({
                      message: 'Only show on specific pages',
                      comment:
                        'Radio option to show the chat widget launcher only on matching pages'
                    }),
                    hint: t({
                      message: 'Hide everywhere except listed rules',
                      comment: 'Subtitle under Only show on specific pages radio option'
                    })
                  }
                ] as const
              ).map((option) => {
                const selected = mode === option.value
                return (
                  <label
                    key={option.value}
                    className={`flex flex-col gap-0.5 rounded-lg border px-3 py-2.5 text-left transition-colors focus-within:ring-2 focus-within:ring-primary/40 ${
                      selected
                        ? 'border-primary bg-primary/10 text-foreground'
                        : 'border-border bg-background text-subtle-foreground hover:border-border/80 hover:text-foreground'
                    } ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
                  >
                    <input
                      type="radio"
                      name="ws-visibility-mode"
                      value={option.value}
                      checked={selected}
                      disabled={disabled}
                      onChange={() => {
                        setMode(option.value)
                        setRuleError(null)
                      }}
                      className="sr-only"
                    />
                    <span className="text-xs font-semibold text-foreground">{option.title}</span>
                    <span className="text-[11px] text-subtle-foreground">{option.hint}</span>
                  </label>
                )
              })}
            </div>
          </div>

          {/* Page pattern editor when filtering is active */}
          {mode !== 'all' ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="ws-visibility-rule-input">
                  {mode === 'exclude' ? (
                    <Trans comment="Label for the list of URL patterns where the chat launcher is hidden">
                      Pages where the launcher is hidden
                    </Trans>
                  ) : (
                    <Trans comment="Label for the list of URL patterns where the chat launcher is shown">
                      Pages where the launcher is shown
                    </Trans>
                  )}
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="ws-visibility-rule-input"
                    type="text"
                    disabled={disabled}
                    maxLength={200}
                    placeholder={t({
                      message: '/checkout, /app/*, or docs.example.com/*',
                      comment: 'Placeholder showing example path and domain wildcard rules'
                    })}
                    value={draftRule}
                    onChange={(e) => {
                      setDraftRule(e.target.value)
                      if (ruleError) setRuleError(null)
                    }}
                    onKeyDown={handleRuleKeyDown}
                  />
                  {isAdmin ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      disabled={disabled || !draftRule.trim()}
                      onClick={() => addPattern(draftRule)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <Trans comment="Button that adds a URL visibility rule to the list">
                        Add Rule
                      </Trans>
                    </Button>
                  ) : null}
                </div>
                {ruleError ? <p className="text-xs text-destructive">{ruleError}</p> : null}
                <p className="text-xs text-subtle-foreground">
                  <Trans>
                    Use <code className="font-mono">*</code> as a wildcard (for example{' '}
                    <code className="font-mono">/checkout/*</code> or{' '}
                    <code className="font-mono">*/embed/*</code>). Prefix with a domain such as{' '}
                    <code className="font-mono">app.example.com/*</code> to target a specific host.
                  </Trans>
                </p>
              </div>

              {patterns.length > 0 ? (
                <ul
                  className="flex flex-wrap gap-2"
                  aria-label={t`Configured page visibility rules`}
                >
                  {patterns.map((pattern, index) => (
                    <li
                      key={pattern}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 font-mono text-xs text-foreground"
                    >
                      <span className="truncate">{pattern}</span>
                      {isAdmin ? (
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => removePattern(index)}
                          aria-label={t({
                            message: `Remove rule ${pattern}`,
                            comment: 'Accessible label for button removing a page visibility rule'
                          })}
                          className="cursor-pointer rounded p-0.5 text-subtle-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : mode === 'include' ? (
                <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-subtle/40 px-3 py-2.5 text-xs text-foreground">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                  <p>
                    <Trans>
                      No pages listed yet. Saving &ldquo;Only show on specific pages&rdquo; with an
                      empty list will hide the floating launcher everywhere.
                    </Trans>
                  </p>
                </div>
              ) : (
                <p className="text-xs text-subtle-foreground">
                  <Trans>No excluded pages yet. Add a path or URL pattern above.</Trans>
                </p>
              )}
            </div>
          ) : null}

          {/* Live URL tester */}
          <VisibilityUrlTester config={liveConfig} />

          {saveMutation.error ? (
            <p className="text-xs text-destructive">{saveMutation.error.message}</p>
          ) : null}

          {isAdmin ? (
            <div className="flex justify-end">
              <Button
                type="submit"
                size="md"
                disabled={saveMutation.isPending || (!hasChanges && !draftRule.trim())}
              >
                {saveMutation.isPending ? (
                  <Trans comment="Submit button loading state while saving widget visibility settings">
                    Saving...
                  </Trans>
                ) : (
                  <Trans>Save Visibility Rules</Trans>
                )}
              </Button>
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  )
}
