import { Trans, useLingui } from '@lingui/react/macro'
import { safeHref, type WorkspaceDetail } from '@subiza/shared'
import { Check, Copy, ExternalLink, Fingerprint, Layers, Shield, Users } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { toast } from '@/stores/toast-store'

export interface WorkspaceIdentityCardProps {
  workspace: WorkspaceDetail
}

export function WorkspaceIdentityCard({ workspace }: WorkspaceIdentityCardProps) {
  const { t } = useLingui()
  const [copiedField, setCopiedField] = useState<'id' | 'helpUrl' | 'domainUrl' | null>(null)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const helpCenterUrl = `${origin}/help/${workspace.slug}`
  const customDomainUrl = workspace.customDomain ? `https://${workspace.customDomain}` : null

  function copyValue(field: 'id' | 'helpUrl' | 'domainUrl', value: string, label: string) {
    void navigator.clipboard.writeText(value)
    setCopiedField(field)
    toast.success(
      t({
        message: `${label} copied`,
        comment: 'Toast after copying a workspace identifier or URL'
      })
    )
    window.setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 1600)
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Fingerprint className="h-4 w-4 text-primary-text" />
              <Trans>Workspace Identity &amp; Overview</Trans>
            </CardTitle>
            <CardDescription>
              <Trans>
                Use your Workspace ID when configuring the web widget, REST API, CLI, or webhooks.
              </Trans>
            </CardDescription>
          </div>
          <div className="flex items-center gap-1.5">
            <Badge pill tone="accent">
              {workspace.planTier}
            </Badge>
            <Badge pill>{workspace.role}</Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Workspace ID copy row */}
        <div className="space-y-1.5">
          <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
            <Trans>Workspace ID</Trans>
          </p>
          <div className="flex items-center gap-2 rounded-xl border border-border/80 bg-background/70 px-3 py-2">
            <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
              {workspace.id}
            </code>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              aria-label={t`Copy workspace ID`}
              onClick={() => copyValue('id', workspace.id, t`Workspace ID`)}
            >
              {copiedField === 'id' ? (
                <Check className="h-3 w-3 text-success" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedField === 'id' ? (
                <Trans comment="Label shown after copying the workspace ID">Copied</Trans>
              ) : (
                <Trans comment="Button that copies the workspace ID">Copy</Trans>
              )}
            </Button>
          </div>
        </div>

        {/* Public Help Center URL */}
        <div className="space-y-1.5">
          <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
            <Trans>Help Center URL</Trans>
          </p>
          <div className="flex items-center gap-2 rounded-xl border border-border/80 bg-background/70 px-3 py-2">
            <code className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
              {helpCenterUrl}
            </code>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={t`Copy Help Center URL`}
              onClick={() => copyValue('helpUrl', helpCenterUrl, t`Help Center URL`)}
            >
              {copiedField === 'helpUrl' ? (
                <Check className="h-3 w-3 text-success" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </Button>
            <a
              href={safeHref(helpCenterUrl) ?? '#'}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t`Open Help Center in new tab`}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <ExternalLink className="h-3 w-3" />
              <Trans comment="Link that opens the Help Center URL in a new tab">Open</Trans>
            </a>
          </div>
          {customDomainUrl ? (
            <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/50 px-3 py-2">
              <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                {customDomainUrl}
              </code>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-label={t`Copy custom domain URL`}
                onClick={() => copyValue('domainUrl', customDomainUrl, t`Custom domain URL`)}
              >
                {copiedField === 'domainUrl' ? (
                  <Check className="h-3 w-3 text-success" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </Button>
              <a
                href={safeHref(customDomainUrl) ?? '#'}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t`Open custom domain Help Center`}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <ExternalLink className="h-3 w-3" />
                <Trans comment="Link that opens the custom domain Help Center in a new tab">
                  Open
                </Trans>
              </a>
            </div>
          ) : null}
        </div>

        {/* Summary metadata grid */}
        <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-4">
          <div className="rounded-xl border border-border/70 bg-background/50 px-3 py-2.5">
            <p className="flex items-center gap-1.5 type-micro font-medium text-subtle-foreground">
              <Users className="h-3 w-3" />
              <Trans comment="Stat label for the number of workspace members">Members</Trans>
            </p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-foreground">
              {workspace.memberCount}
            </p>
          </div>
          <div className="rounded-xl border border-border/70 bg-background/50 px-3 py-2.5">
            <p className="flex items-center gap-1.5 type-micro font-medium text-subtle-foreground">
              <Layers className="h-3 w-3" />
              <Trans>Routing Teams</Trans>
            </p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-foreground">
              {workspace.teamCount}
            </p>
          </div>
          <div className="rounded-xl border border-border/70 bg-background/50 px-3 py-2.5">
            <p className="flex items-center gap-1.5 type-micro font-medium text-subtle-foreground">
              <Shield className="h-3 w-3" />
              <Trans comment="Stat label for data retention period in days">Retention</Trans>
            </p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-foreground">
              <Trans comment="Number of data retention days">{workspace.retentionDays}d</Trans>
            </p>
          </div>
          <div className="rounded-xl border border-border/70 bg-background/50 px-3 py-2.5">
            <p className="type-micro font-medium text-subtle-foreground">
              <Trans comment="Stat label for workspace creation date">Created</Trans>
            </p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-foreground">
              {new Date(workspace.createdAt).toLocaleDateString()}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
