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
  const [copiedField, setCopiedField] = useState<'id' | 'helpUrl' | 'domainUrl' | null>(null)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const helpCenterUrl = `${origin}/help/${workspace.slug}`
  const customDomainUrl = workspace.customDomain ? `https://${workspace.customDomain}` : null

  function copyValue(field: 'id' | 'helpUrl' | 'domainUrl', value: string, label: string) {
    void navigator.clipboard.writeText(value)
    setCopiedField(field)
    toast.success(`${label} copied`)
    window.setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 1600)
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Fingerprint className="h-4 w-4 text-primary-text" />
              Workspace Identity &amp; Overview
            </CardTitle>
            <CardDescription>
              Use your Workspace ID when configuring the web widget, REST API, CLI, or webhooks.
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
            Workspace ID
          </p>
          <div className="flex items-center gap-2 rounded-xl border border-border/80 bg-background/70 px-3 py-2">
            <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
              {workspace.id}
            </code>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              aria-label="Copy workspace ID"
              onClick={() => copyValue('id', workspace.id, 'Workspace ID')}
            >
              {copiedField === 'id' ? (
                <Check className="h-3 w-3 text-success" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedField === 'id' ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </div>

        {/* Public Help Center URL */}
        <div className="space-y-1.5">
          <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
            Help Center URL
          </p>
          <div className="flex items-center gap-2 rounded-xl border border-border/80 bg-background/70 px-3 py-2">
            <code className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
              {helpCenterUrl}
            </code>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label="Copy Help Center URL"
              onClick={() => copyValue('helpUrl', helpCenterUrl, 'Help Center URL')}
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
              aria-label="Open Help Center in new tab"
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <ExternalLink className="h-3 w-3" />
              Open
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
                aria-label="Copy custom domain URL"
                onClick={() => copyValue('domainUrl', customDomainUrl, 'Custom domain URL')}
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
                aria-label="Open custom domain Help Center"
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <ExternalLink className="h-3 w-3" />
                Open
              </a>
            </div>
          ) : null}
        </div>

        {/* Summary metadata grid */}
        <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-4">
          <div className="rounded-xl border border-border/70 bg-background/50 px-3 py-2.5">
            <p className="flex items-center gap-1.5 type-micro font-medium text-subtle-foreground">
              <Users className="h-3 w-3" />
              Members
            </p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-foreground">
              {workspace.memberCount}
            </p>
          </div>
          <div className="rounded-xl border border-border/70 bg-background/50 px-3 py-2.5">
            <p className="flex items-center gap-1.5 type-micro font-medium text-subtle-foreground">
              <Layers className="h-3 w-3" />
              Routing Teams
            </p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-foreground">
              {workspace.teamCount}
            </p>
          </div>
          <div className="rounded-xl border border-border/70 bg-background/50 px-3 py-2.5">
            <p className="flex items-center gap-1.5 type-micro font-medium text-subtle-foreground">
              <Shield className="h-3 w-3" />
              Retention
            </p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-foreground">
              {workspace.retentionDays}d
            </p>
          </div>
          <div className="rounded-xl border border-border/70 bg-background/50 px-3 py-2.5">
            <p className="type-micro font-medium text-subtle-foreground">Created</p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-foreground">
              {new Date(workspace.createdAt).toLocaleDateString()}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
