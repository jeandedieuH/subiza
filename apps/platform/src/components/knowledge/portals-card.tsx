import { Trans, useLingui } from '@lingui/react/macro'
import type { KbPortalDto } from '@subiza/shared'
import { useMutation } from '@tanstack/react-query'
import { CheckCircle2, Globe2, Lock, Pencil, Plus, Trash2, X } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { buildApiUrl } from '@/lib/api'
import { useWorkspaceEntitlements } from '@/lib/use-entitlements'
import { toast } from '@/stores/toast-store'

interface PortalFormState {
  name: string
  customDomain: string
  visibility: 'public' | 'private'
  allowedEmailDomains: string
  allowKnownContacts: boolean
  logoUrl: string
  faviconUrl: string
  brandColor: string
}

const EMPTY_FORM: PortalFormState = {
  name: '',
  customDomain: '',
  visibility: 'public',
  allowedEmailDomains: '',
  allowKnownContacts: true,
  logoUrl: '',
  faviconUrl: '',
  brandColor: ''
}

function parseDomains(value: string): string[] {
  return value
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean)
}

/** Portal administration for multi-brand Help Centers, custom domains, and private access control. */
export function PortalsCard({
  workspaceId,
  portals,
  onChanged
}: {
  workspaceId: string | null
  portals: KbPortalDto[]
  onChanged: () => Promise<void>
}) {
  const { t } = useLingui()
  const { hasFeature } = useWorkspaceEntitlements(workspaceId)
  const canCustomDomain = hasFeature('customHelpCenterDomain')
  const canPrivatePortal = hasFeature('privatePortals')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<PortalFormState>(EMPTY_FORM)

  function startEdit(portal: KbPortalDto) {
    setEditingId(portal.id)
    setForm({
      name: portal.name,
      customDomain: portal.customDomain ?? '',
      visibility: portal.visibility ?? 'public',
      allowedEmailDomains: (portal.allowedEmailDomains ?? []).join(', '),
      allowKnownContacts: portal.allowKnownContacts ?? true,
      logoUrl: portal.logoUrl ?? '',
      faviconUrl: portal.faviconUrl ?? '',
      brandColor: portal.brandColor ?? ''
    })
  }

  function resetForm() {
    setEditingId(null)
    setForm(EMPTY_FORM)
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: form.name.trim(),
        ...(canCustomDomain
          ? { customDomain: form.customDomain.trim().toLowerCase() || null }
          : {}),
        ...(canPrivatePortal
          ? {
              visibility: form.visibility,
              allowedEmailDomains: parseDomains(form.allowedEmailDomains),
              allowKnownContacts: form.allowKnownContacts
            }
          : {}),
        logoUrl: form.logoUrl.trim() || null,
        faviconUrl: form.faviconUrl.trim() || null,
        brandColor: form.brandColor.trim() || null,
        defaultLocale: 'en'
      }
      const path = editingId
        ? `/api/v1/workspaces/${workspaceId}/kb/portals/${editingId}`
        : `/api/v1/workspaces/${workspaceId}/kb/portals`
      const res = await fetch(buildApiUrl(path), {
        method: editingId ? 'PATCH' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(body.error ?? t`Failed to save portal`)
      }
    },
    onSuccess: async () => {
      toast.success(editingId ? t`Portal updated` : t`Portal created`, form.name.trim())
      resetForm()
      await onChanged()
    },
    onError: (error) => toast.error(t`Failed to save portal`, error.message)
  })

  const deleteMutation = useMutation({
    mutationFn: async (portalId: string) => {
      const res = await fetch(
        buildApiUrl(`/api/v1/workspaces/${workspaceId}/kb/portals/${portalId}`),
        { method: 'DELETE', credentials: 'include' }
      )
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(body.error ?? t`Failed to delete portal`)
      }
    },
    onSuccess: async () => {
      toast.success(t`Portal deleted`)
      if (editingId) resetForm()
      await onChanged()
    },
    onError: (error) => toast.error(t`Failed to delete portal`, error.message)
  })

  const verifyDomainMutation = useMutation({
    mutationFn: async (portalId: string) => {
      const res = await fetch(
        buildApiUrl(`/api/v1/workspaces/${workspaceId}/kb/portals/${portalId}/verify-domain`),
        { method: 'POST', credentials: 'include' }
      )
      const body = (await res.json().catch(() => ({}))) as {
        verified?: boolean
        sslStatus?: string
        message?: string
        error?: string
      }
      if (!res.ok) throw new Error(body.error ?? t`DNS verification failed`)
      return body
    },
    onSuccess: async (result) => {
      if (result.verified) toast.success(t`Domain verified`, result.message ?? '')
      else toast.warning(t`DNS not verified yet`, result.message ?? '')
      await onChanged()
    },
    onError: (error) => toast.error(t`DNS verification failed`, error.message)
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (form.name.trim()) saveMutation.mutate()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Trans>Help Center Portals</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>Brand, locale, custom-domain, and private access settings for Help Centers.</Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="space-y-3" onSubmit={submit}>
          <div>
            <Label htmlFor="portal-name">
              <Trans>Portal name</Trans>
            </Label>
            <Input
              id="portal-name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder={t({
                message: 'Acme Help Center',
                comment: 'Example help center portal name placeholder'
              })}
            />
          </div>
          <div>
            <div className="mb-1 flex items-center gap-2">
              <Label htmlFor="portal-domain" className="mb-0">
                <Trans>Custom domain</Trans>
              </Label>
              {!canCustomDomain ? <Badge tone="neutral">Growth+</Badge> : null}
            </div>
            <Input
              id="portal-domain"
              disabled={!canCustomDomain}
              value={form.customDomain}
              onChange={(e) => setForm((f) => ({ ...f, customDomain: e.target.value }))}
              placeholder="help.example.com"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="portal-logo">
                <Trans>Logo URL</Trans>
              </Label>
              <Input
                id="portal-logo"
                value={form.logoUrl}
                onChange={(e) => setForm((f) => ({ ...f, logoUrl: e.target.value }))}
                placeholder="https://cdn.example.com/logo.png"
              />
            </div>
            <div>
              <Label htmlFor="portal-favicon">
                <Trans>Favicon URL</Trans>
              </Label>
              <Input
                id="portal-favicon"
                value={form.faviconUrl}
                onChange={(e) => setForm((f) => ({ ...f, faviconUrl: e.target.value }))}
                placeholder="https://cdn.example.com/favicon.png"
              />
            </div>
          </div>
          <div>
            <Label htmlFor="portal-brand-color">
              <Trans>Brand color (hex)</Trans>
            </Label>
            <Input
              id="portal-brand-color"
              value={form.brandColor}
              onChange={(e) => setForm((f) => ({ ...f, brandColor: e.target.value }))}
              placeholder="#155eef"
            />
          </div>
          <div className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-3">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="portal-visibility" className="mb-0 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" />
                <Trans>Portal visibility</Trans>
              </Label>
              {!canPrivatePortal ? <Badge tone="neutral">Scale+</Badge> : null}
            </div>
            <Select
              id="portal-visibility"
              disabled={!canPrivatePortal}
              value={canPrivatePortal ? form.visibility : 'public'}
              onChange={(e) =>
                setForm((f) => ({ ...f, visibility: e.target.value as 'public' | 'private' }))
              }
            >
              <option value="public">{t`Public (anyone can view)`}</option>
              <option value="private">{t`Private (magic-link or agent login required)`}</option>
            </Select>
            {canPrivatePortal && form.visibility === 'private' ? (
              <div className="space-y-2 pt-1">
                <div>
                  <Label htmlFor="portal-allowed-domains">
                    <Trans>Allowed email domains (comma-separated)</Trans>
                  </Label>
                  <Input
                    id="portal-allowed-domains"
                    value={form.allowedEmailDomains}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, allowedEmailDomains: e.target.value }))
                    }
                    placeholder="acme.com, partner.org"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={form.allowKnownContacts}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, allowKnownContacts: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-border"
                  />
                  <Trans>Allow known workspace contacts to sign in</Trans>
                </label>
              </div>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="submit"
              disabled={!workspaceId || !form.name.trim() || saveMutation.isPending}
            >
              {editingId ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              {editingId ? <Trans>Save portal</Trans> : <Trans>Create portal</Trans>}
            </Button>
            {editingId ? (
              <Button type="button" variant="outline" onClick={resetForm}>
                <X className="h-3.5 w-3.5" /> <Trans>Cancel</Trans>
              </Button>
            ) : null}
          </div>
        </form>
        <div className="space-y-2">
          {portals.map((portal) => (
            <div key={portal.id} className="space-y-2 rounded-xl border border-border/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium">
                  <Globe2 className="h-4 w-4" />
                  <span>{portal.name}</span>
                  {portal.visibility === 'private' ? (
                    <Badge pill tone="warning">
                      <Trans>Private</Trans>
                    </Badge>
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge pill tone={portal.customDomain ? 'accent' : 'neutral'}>
                    {portal.customDomain ?? portal.slug}
                  </Badge>
                  {portal.customDomain && canCustomDomain ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={verifyDomainMutation.isPending}
                      onClick={() => verifyDomainMutation.mutate(portal.id)}
                    >
                      <Trans>Verify DNS</Trans>
                    </Button>
                  ) : null}
                  <button
                    type="button"
                    aria-label={t`Edit ${portal.name}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-subtle-foreground hover:bg-accent hover:text-foreground"
                    onClick={() => startEdit(portal)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={t`Delete ${portal.name}`}
                    disabled={deleteMutation.isPending}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-subtle-foreground hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => deleteMutation.mutate(portal.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                {portal.defaultLocale} · {portal.supportedLocales.join(', ')} · SSL{' '}
                {portal.sslStatus}
              </p>
            </div>
          ))}
          {portals.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              <Trans>
                No portals yet. Existing content remains available on the legacy workspace URL.
              </Trans>
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
