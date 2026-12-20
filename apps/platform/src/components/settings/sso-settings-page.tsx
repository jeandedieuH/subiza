import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type { SsoProviderDto, SsoProviderType } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Lock, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { i18n } from '@/i18n'
import { buildApiUrl } from '@/lib/api'
import { useWorkspace } from '@/lib/workspace-context'
import { toast } from '@/stores/toast-store'

async function fetchSsoProviders(workspaceId: string) {
  const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/sso/providers`), {
    credentials: 'include'
  })
  if (res.status === 404) return { eeEnabled: false as const, providers: [] as SsoProviderDto[] }
  if (!res.ok) {
    const status = res.status
    throw new Error(i18n._(msg`Failed to load SSO providers (${status})`))
  }
  const data = (await res.json()) as { providers: SsoProviderDto[] }
  return { eeEnabled: true as const, providers: data.providers }
}

export function SsoSettingsPage() {
  const { t } = useLingui()
  const { workspaceId } = useWorkspace()
  const queryClient = useQueryClient()

  const [providerType, setProviderType] = useState<SsoProviderType>('oidc')
  const [domain, setDomain] = useState('')
  const [issuer, setIssuer] = useState('')
  const [metadataXmlOrUrl, setMetadataXmlOrUrl] = useState('')
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [defaultRole, setDefaultRole] = useState<'admin' | 'agent' | 'viewer'>('agent')

  const query = useQuery({
    queryKey: ['ee-sso-providers', workspaceId],
    queryFn: () => fetchSsoProviders(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/sso/providers`), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerType,
          domain: domain.trim().toLowerCase(),
          issuer: issuer.trim(),
          metadataXmlOrUrl: metadataXmlOrUrl.trim() || null,
          clientId: clientId.trim() || null,
          clientSecret: clientSecret.trim() || null,
          defaultRole,
          enabled: true
        })
      })
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(err.error ?? t`Could not save SSO provider`)
      }
      return res.json()
    },
    onSuccess: async () => {
      setDomain('')
      setIssuer('')
      setMetadataXmlOrUrl('')
      setClientId('')
      setClientSecret('')
      toast.success(t`SSO provider configured`)
      await queryClient.invalidateQueries({ queryKey: ['ee-sso-providers', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to save SSO provider`, err.message)
  })

  const deleteMutation = useMutation({
    mutationFn: async (providerId: string) => {
      const res = await fetch(
        buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/sso/providers/${providerId}`),
        { method: 'DELETE', credentials: 'include' }
      )
      if (!res.ok) throw new Error(t`Could not delete SSO provider`)
    },
    onSuccess: async () => {
      toast.success(t`SSO provider removed`)
      await queryClient.invalidateQueries({ queryKey: ['ee-sso-providers', workspaceId] })
    }
  })

  const eeEnabled = query.data?.eeEnabled ?? true
  const providers = query.data?.providers ?? []

  return (
    <PageShell>
      <PageHeader
        title={t`Enterprise SSO (SAML 2.0 & OIDC)`}
        description={t`Configure domain-verified SSO with automatic JIT workspace provisioning.`}
        badge={
          <Badge pill tone="accent">
            Enterprise /ee
          </Badge>
        }
      />

      <PageContent maxWidth="lg">
        {query.isLoading ? (
          <Skeleton className="h-64 w-full rounded-xl" />
        ) : !eeEnabled ? (
          <EmptyState
            icon={<Lock className="h-4 w-4" />}
            title={t`Enterprise license required`}
            description={t`SAML 2.0 and OIDC SSO are part of Subiza Enterprise (/ee). Set SUBIZA_LICENSE_KEY to enable this module.`}
          />
        ) : (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Plus className="h-4 w-4 text-primary-text" />
                  <Trans>Add Identity Provider</Trans>
                </CardTitle>
                <CardDescription>
                  <Trans>
                    Users signing in with a matching email domain are routed to your IdP and
                    provisioned automatically.
                  </Trans>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="sso-type">
                      <Trans>Protocol</Trans>
                    </Label>
                    <Select
                      id="sso-type"
                      value={providerType}
                      onChange={(e) => setProviderType(e.target.value as SsoProviderType)}
                    >
                      <option value="oidc">OIDC / OAuth 2.0</option>
                      <option value="saml">SAML 2.0</option>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sso-domain">
                      <Trans>Email Domain</Trans>
                    </Label>
                    <Input
                      id="sso-domain"
                      value={domain}
                      onChange={(e) => setDomain(e.target.value)}
                      placeholder="acme.com"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sso-role">
                      <Trans>Default JIT Role</Trans>
                    </Label>
                    <Select
                      id="sso-role"
                      value={defaultRole}
                      onChange={(e) =>
                        setDefaultRole(e.target.value as 'admin' | 'agent' | 'viewer')
                      }
                    >
                      <option value="agent">{t`Agent`}</option>
                      <option value="viewer">{t`Viewer`}</option>
                      <option value="admin">{t`Admin`}</option>
                    </Select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="sso-issuer">
                      <Trans>Issuer / IdP URL</Trans>
                    </Label>
                    <Input
                      id="sso-issuer"
                      value={issuer}
                      onChange={(e) => setIssuer(e.target.value)}
                      placeholder="https://acme.okta.com/oauth2/default"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sso-meta">
                      {providerType === 'saml'
                        ? t`SAML SSO URL / Metadata`
                        : t`Discovery Metadata URL (optional)`}
                    </Label>
                    <Input
                      id="sso-meta"
                      value={metadataXmlOrUrl}
                      onChange={(e) => setMetadataXmlOrUrl(e.target.value)}
                      placeholder="https://acme.okta.com/app/sso/saml"
                    />
                  </div>
                </div>

                {providerType === 'oidc' ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="sso-client-id">
                        <Trans>Client ID</Trans>
                      </Label>
                      <Input
                        id="sso-client-id"
                        value={clientId}
                        onChange={(e) => setClientId(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="sso-client-secret">
                        <Trans>Client Secret</Trans>
                      </Label>
                      <Input
                        id="sso-client-secret"
                        type="password"
                        value={clientSecret}
                        onChange={(e) => setClientSecret(e.target.value)}
                      />
                    </div>
                  </div>
                ) : null}

                <Button
                  type="button"
                  disabled={!domain.trim() || !issuer.trim() || createMutation.isPending}
                  onClick={() => createMutation.mutate()}
                >
                  <Trans>Save SSO Provider</Trans>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>
                  <Trans>Configured Providers</Trans>
                </CardTitle>
              </CardHeader>
              <CardContent className="divide-y divide-border/70">
                {providers.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    <Trans>No SSO providers configured yet.</Trans>
                  </p>
                ) : (
                  providers.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-4 py-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">{p.domain}</span>
                          <Badge>{p.providerType.toUpperCase()}</Badge>
                          <Badge pill tone={p.enabled ? 'success' : 'neutral'}>
                            {p.enabled ? t`Enabled` : t`Disabled`}
                          </Badge>
                        </div>
                        <p className="font-mono type-micro text-muted-foreground">
                          <Trans comment="Label preceding the SSO callback redirect URL">
                            Callback: {p.callbackUrl}
                          </Trans>
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="xs"
                          onClick={() => {
                            void navigator.clipboard.writeText(p.callbackUrl)
                            toast.success(t`Callback URL copied`)
                          }}
                        >
                          <Copy className="h-3 w-3" />
                          <Trans>Copy ACS / Redirect URL</Trans>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t`Delete provider`}
                          onClick={() => deleteMutation.mutate(p.id)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </PageContent>
    </PageShell>
  )
}
