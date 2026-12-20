import { Trans, useLingui } from '@lingui/react/macro'
import type { KbPortalDto } from '@subiza/shared'
import { useMutation } from '@tanstack/react-query'
import { Globe2, Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createKbPortal } from '@/lib/api'
import { toast } from '@/stores/toast-store'

/** Portal administration for multi-brand Help Centers and their custom domains. */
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
  const [name, setName] = useState('')
  const [domain, setDomain] = useState('')
  const mutation = useMutation({
    mutationFn: () =>
      createKbPortal({
        workspaceId: workspaceId ?? '',
        name: name.trim(),
        customDomain: domain.trim() || null,
        defaultLocale: 'en'
      }),
    onSuccess: async () => {
      toast.success(t`Portal created`, name.trim())
      setName('')
      setDomain('')
      await onChanged()
    },
    onError: (error) => toast.error(t`Failed to create portal`, error.message)
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (name.trim()) mutation.mutate()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Trans>Help Center Portals</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>Brand, locale, and custom-domain entry points for public knowledge.</Trans>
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
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t({
                message: 'Acme Help Center',
                comment: 'Example help center portal name placeholder'
              })}
            />
          </div>
          <div>
            <Label htmlFor="portal-domain">
              <Trans>Custom domain</Trans>
            </Label>
            <Input
              id="portal-domain"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="help.example.com"
            />
          </div>
          <Button type="submit" disabled={!workspaceId || !name.trim() || mutation.isPending}>
            <Plus className="h-3.5 w-3.5" /> <Trans>Create portal</Trans>
          </Button>
        </form>
        <div className="space-y-2">
          {portals.map((portal) => (
            <div key={portal.id} className="rounded-xl border border-border/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium">
                  <Globe2 className="h-4 w-4" />
                  {portal.name}
                </div>
                <Badge pill tone={portal.customDomain ? 'accent' : 'neutral'}>
                  {portal.customDomain ?? portal.slug}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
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
