import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type { SsoProviderDto, SsoProviderType } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Copy, Lock, Pencil, Plus, ShieldCheck, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { PlanGateCard } from '@/components/ui/plan-gate-card'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { i18n } from '@/i18n'
import { buildApiUrl } from '@/lib/api'
import { useWorkspaceEntitlements } from '@/lib/use-entitlements'
import { useWorkspace } from '@/lib/workspace-context'
import { toast } from '@/stores/toast-store'

async function fetchSsoProviders(workspaceId: string) {
  const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/sso/providers`), {
    credentials: 'include'
  })
  if (res.status === 404) {
    return { status: 'disabled' as const, providers: [] as SsoProviderDto[] }
  }
  if (res.status === 403) {
    return { status: 'forbidden' as const, providers: [] as SsoProviderDto[] }
  }
  if (!res.ok) {
    const status = res.status
    throw new Error(i18n._(msg`Failed to load SSO providers (${status})`))
  }
  const data = (await res.json()) as { providers: SsoProviderDto[] }
  return { status: 'ok' as const, providers: data.providers }
}

export function SsoSettingsPage() {
  const { t } = useLingui()
  const { workspaceId } = useWorkspace()
  const queryClient = useQueryClient()
  const { entitlements, hasFeature, isCloud } = useWorkspaceEntitlements(workspaceId)
  const canSso = hasFeature('sso')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [providerType, setProviderType] = useState<SsoProviderType>('oidc')
  const [domain, setDomain] = useState('')
  const [issuer, setIssuer] = useState('')
  const [ssoUrl, setSsoUrl] = useState('')
  const [idpCertificatePem, setIdpCertificatePem] = useState('')
  const [metadataXmlOrUrl, setMetadataXmlOrUrl] = useState('')
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [defaultRole, setDefaultRole] = useState<'admin' | 'agent' | 'viewer'>('agent')

  const query = useQuery({
    queryKey: ['ee-sso-providers', workspaceId],
    queryFn: () => fetchSsoProviders(workspaceId ?? ''),
    enabled: Boolean(workspaceId && canSso)
  })

  function resetForm() {
    setEditingId(null)
    setProviderType('oidc')
    setDomain('')
    setIssuer('')
    setSsoUrl('')
    setIdpCertificatePem('')
    setMetadataXmlOrUrl('')
    setClientId('')
    setClientSecret('')
    setDefaultRole('agent')
  }

  function startEdit(p: SsoProviderDto) {
    setEditingId(p.id)
    setProviderType(p.providerType)
    setDomain(p.domain)
    setIssuer(p.issuer)
    setSsoUrl(p.ssoUrl ?? '')
    setIdpCertificatePem('')
    setMetadataXmlOrUrl(p.metadataXmlOrUrl ?? '')
    setClientId(p.clientId ?? '')
    setClientSecret('')
    setDefaultRole(p.defaultRole)
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const path = editingId
        ? `/api/v1/workspaces/${workspaceId}/ee/sso/providers/${editingId}`
        : `/api/v1/workspaces/${workspaceId}/ee/sso/providers`
      const res = await fetch(buildApiUrl(path), {
        method: editingId ? 'PATCH' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerType,
          domain: domain.trim().toLowerCase(),
          issuer: issuer.trim(),
          ssoUrl: ssoUrl.trim() || null,
          idpCertificatePem: idpCertificatePem.trim() || null,
          metadataXmlOrUrl: metadataXmlOrUrl.trim() || null,
          clientId: clientId.trim() || null,
          ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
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
      toast.success(editingId ? t`SSO provider updated` : t`SSO provider configured`)
      resetForm()
      await queryClient.invalidateQueries({ queryKey: ['ee-sso-providers', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to save SSO provider`, err.message)
  })

  const verifyDomainMutation = useMutation({
    mutationFn: async (providerId: string) => {
      const res = await fetch(
        buildApiUrl(
          `/api/v1/workspaces/${workspaceId}/ee/sso/providers/${providerId}/verify-domain`
        ),
        { method: 'POST', credentials: 'include' }
      )
      const body = (await res.json().catch(() => ({}))) as {
        verified?: boolean
        txtRecord?: string
        message?: string
        error?: string
      }
      if (!res.ok) throw new Error(body.error ?? t`Domain verification failed`)
      return body
    },
    onSuccess: async (res) => {
      if (res.verified) toast.success(t`Domain verified`, res.message ?? '')
      else toast.warning(t`DNS TXT record not found yet`, res.message ?? '')
      await queryClient.invalidateQueries({ queryKey: ['ee-sso-providers', workspaceId] })
    },
    onError: (err) => toast.error(t`Domain verification failed`, err.message)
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

  const providers = query.data?.providers ?? []
  const blockedOnCloud =
    (entitlements && isCloud && !canSso) || (isCloud && query.data?.status === 'forbidden')

  return (
    <PageShell>
      <PageHeader
        title={t`Enterprise SSO (SAML 2.0 & OIDC)`}
        description={t`Configure domain-verified SSO with automatic JIT workspace provisioning.`}
        badge={
          <Badge pill tone="accent">
            Enterprise
          </Badge>
        }
      />

      <PageContent maxWidth="lg">
        {blockedOnCloud ? (
          <PlanGateCard
            title={t`Enterprise SSO requires the Enterprise plan`}
            description={t`Enable SAML 2.0, OIDC with PKCE, DNS domain verification, and JIT provisioning for your organization.`}
            requiredPlan={t`Enterprise`}
            ctaLabel={t`Contact sales`}
            ctaHref="mailto:sales@subiza.com"
          />
        ) : query.isLoading ? (
          <Skeleton className="h-64 w-full rounded-xl" />
        ) : query.data?.status === 'disabled' ? (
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
                  {editingId ? (
                    <Pencil className="h-4 w-4 text-primary-text" />
                  ) : (
                    <Plus className="h-4 w-4 text-primary-text" />
                  )}
                  {editingId ? (
                    <Trans>Edit Identity Provider</Trans>
                  ) : (
                    <Trans>Add Identity Provider</Trans>
                  )}
                </CardTitle>
                <CardDescription>
                  <Trans>
                    Users signing in with a verified email domain are routed to your IdP and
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
                      <Trans>Issuer / IdP Entity ID</Trans>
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
                        ? t`Metadata URL or XML (optional)`
                        : t`Discovery Metadata URL (optional)`}
                    </Label>
                    <Input
                      id="sso-meta"
                      value={metadataXmlOrUrl}
                      onChange={(e) => setMetadataXmlOrUrl(e.target.value)}
                      placeholder="https://acme.okta.com/app/metadata"
                    />
                  </div>
                </div>

                {providerType === 'saml' ? (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="sso-url">
                        <Trans>IdP SSO URL (Redirect binding)</Trans>
                      </Label>
                      <Input
                        id="sso-url"
                        value={ssoUrl}
                        onChange={(e) => setSsoUrl(e.target.value)}
                        placeholder="https://acme.okta.com/app/sso/saml"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="sso-cert">
                        <Trans>IdP X.509 Certificate (PEM)</Trans>
                      </Label>
                      <Textarea
                        id="sso-cert"
                        mono
                        value={idpCertificatePem}
                        onChange={(e) => setIdpCertificatePem(e.target.value)}
                        placeholder="-----BEGIN CERTIFICATE-----&#10;...&#10;-----END CERTIFICATE-----"
                        className="min-h-24 text-xs"
                      />
                    </div>
                  </div>
                ) : (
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
                        placeholder={editingId ? t`Leave blank to keep existing` : ''}
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    disabled={!domain.trim() || !issuer.trim() || saveMutation.isPending}
                    onClick={() => saveMutation.mutate()}
                  >
                    {editingId ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    {editingId ? (
                      <Trans>Update SSO Provider</Trans>
                    ) : (
                      <Trans>Save SSO Provider</Trans>
                    )}
                  </Button>
                  {editingId ? (
                    <Button type="button" variant="outline" onClick={resetForm}>
                      <X className="h-3.5 w-3.5" /> <Trans>Cancel</Trans>
                    </Button>
                  ) : null}
                </div>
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
                  providers.map((p) => {
                    const metadataUrl = buildApiUrl(`/api/v1/sso/saml/metadata/${p.id}`)
                    return (
                      <div key={p.id} className="space-y-2 py-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-foreground">
                                {p.domain}
                              </span>
                              <Badge>{p.providerType.toUpperCase()}</Badge>
                              <Badge pill tone={p.enabled ? 'success' : 'neutral'}>
                                {p.enabled ? t`Enabled` : t`Disabled`}
                              </Badge>
                              <Badge pill tone={p.domainVerifiedAt ? 'success' : 'warning'}>
                                {p.domainVerifiedAt ? t`DNS Verified` : t`DNS Unverified`}
                              </Badge>
                            </div>
                            <p className="font-mono type-micro text-muted-foreground">
                              <Trans comment="Label preceding the SSO callback redirect URL">
                                Callback: {p.callbackUrl}
                              </Trans>
                            </p>
                            {p.domainVerificationToken && !p.domainVerifiedAt ? (
                              <p className="font-mono type-micro text-subtle-foreground">
                                TXT _subiza-sso.{p.domain} = subiza-sso-verify=
                                {p.domainVerificationToken}
                              </p>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {!p.domainVerifiedAt ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={verifyDomainMutation.isPending}
                                onClick={() => verifyDomainMutation.mutate(p.id)}
                              >
                                <ShieldCheck className="h-3 w-3" />
                                <Trans>Verify DNS</Trans>
                              </Button>
                            ) : null}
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
                              <Trans>Copy ACS</Trans>
                            </Button>
                            {p.providerType === 'saml' ? (
                              <Button
                                type="button"
                                variant="secondary"
                                size="xs"
                                onClick={() => {
                                  void navigator.clipboard.writeText(metadataUrl)
                                  toast.success(t`SP metadata URL copied`)
                                }}
                              >
                                <Copy className="h-3 w-3" />
                                <Trans>SP Metadata</Trans>
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={t`Edit provider`}
                              onClick={() => startEdit(p)}
                            >
                              <Pencil className="h-4 w-4" />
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
                      </div>
                    )
                  })
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </PageContent>
    </PageShell>
  )
}
