import { Trans, useLingui } from '@lingui/react/macro'
import {
  evaluateWidgetVisibility,
  isHostQualifiedVisibilityPattern,
  type WidgetVisibilityConfig
} from '@subiza/shared'
import { Eye, EyeOff, FlaskConical } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export interface VisibilityUrlTesterProps {
  config: WidgetVisibilityConfig
}

/**
 * Live URL/path tester so admins can verify page visibility rules before
 * saving them to the workspace. Uses the exact same matcher as the widget.
 */
export function VisibilityUrlTester({ config }: VisibilityUrlTesterProps) {
  const { t } = useLingui()
  const [testUrl, setTestUrl] = useState('')

  const trimmedTestUrl = testUrl.trim()
  const result = useMemo(
    () => (trimmedTestUrl ? evaluateWidgetVisibility(config, trimmedTestUrl) : null),
    [config, trimmedTestUrl]
  )

  const hasHostRule = useMemo(
    () => config.patterns.some((pattern) => isHostQualifiedVisibilityPattern(pattern)),
    [config.patterns]
  )
  const testInputIsPathOnly = Boolean(
    trimmedTestUrl && (trimmedTestUrl.startsWith('/') || trimmedTestUrl.startsWith('?'))
  )

  return (
    <div className="space-y-3 rounded-xl border border-border/80 bg-background/60 p-4">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="ws-visibility-test-url" className="flex items-center gap-1.5 text-xs">
          <FlaskConical className="h-3.5 w-3.5 text-primary-text" />
          <Trans comment="Heading for the live URL rule tester in widget visibility settings">
            Test a URL or path
          </Trans>
        </Label>
        {result ? (
          <Badge pill tone={result.visible ? 'success' : 'neutral'}>
            {result.visible ? (
              <span className="inline-flex items-center gap-1">
                <Eye className="h-3 w-3" />
                <Trans comment="Status badge indicating the floating chat launcher will be shown on the tested URL">
                  Launcher visible
                </Trans>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <EyeOff className="h-3 w-3" />
                <Trans comment="Status badge indicating the floating chat launcher will be hidden on the tested URL">
                  Launcher hidden
                </Trans>
              </span>
            )}
          </Badge>
        ) : null}
      </div>

      <Input
        id="ws-visibility-test-url"
        type="text"
        placeholder={t({
          message: 'https://example.com/checkout or /pricing',
          comment: 'Example URL or path placeholder in the widget visibility tester'
        })}
        value={testUrl}
        onChange={(e) => setTestUrl(e.target.value)}
      />

      {result ? (
        <div className="space-y-1 text-xs text-subtle-foreground">
          {config.mode === 'all' ? (
            <p>
              <Trans>The floating launcher is shown on all pages.</Trans>
            </p>
          ) : config.mode === 'exclude' ? (
            result.matchedPattern ? (
              <p>
                <Trans>
                  Hidden because this URL matched rule{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                    {result.matchedPattern}
                  </code>
                  . Programmatic{' '}
                  <code className="font-mono text-foreground">Subiza(&apos;open&apos;)</code> still
                  opens the chat panel.
                </Trans>
              </p>
            ) : (
              <p>
                <Trans>Visible because this URL did not match any excluded page rule.</Trans>
              </p>
            )
          ) : result.matchedPattern ? (
            <p>
              <Trans>
                Visible because this URL matched allowed rule{' '}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                  {result.matchedPattern}
                </code>
                .
              </Trans>
            </p>
          ) : (
            <p>
              <Trans>
                Hidden because this URL did not match any allowed page rule. Programmatic{' '}
                <code className="font-mono text-foreground">Subiza(&apos;open&apos;)</code> still
                opens the chat panel.
              </Trans>
            </p>
          )}

          {hasHostRule && testInputIsPathOnly ? (
            <p className="text-warning">
              <Trans>
                Tip: you have a domain-specific rule configured. Enter a full URL (including the
                domain) to test domain rules accurately.
              </Trans>
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-subtle-foreground">
          <Trans>
            Enter any page path or full URL to check whether the floating launcher will appear with
            your current rules.
          </Trans>
        </p>
      )}
    </div>
  )
}
