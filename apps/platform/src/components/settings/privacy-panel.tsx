import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { hasMinimumRole, type WorkspaceRole } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Shield, ShieldAlert, Trash2 } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { i18n } from '@/i18n'
import { buildApiUrl, fetchWorkspaceDetail, updateWorkspace } from '@/lib/api'
import { toast } from '@/stores/toast-store'

async function api(path: string, init?: RequestInit) {
  const response = await fetch(buildApiUrl(path), { credentials: 'include', ...init })
  if (!response.ok) {
    const status = response.status
    throw new Error(
      (await response.json().catch(() => ({}))).error ?? i18n._(msg`Request failed (${status})`)
    )
  }
  return response.json()
}

export function PrivacyPanel({
  workspaceId,
  currentRole = null
}: {
  workspaceId: string
  currentRole?: WorkspaceRole | null
}) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [contactId, setContactId] = useState('')
  const [retentionDays, setRetentionDays] = useState('365')
  const [message, setMessage] = useState<string | null>(null)
  const [eraseConfirmOpen, setEraseConfirmOpen] = useState(false)

  const detailQuery = useQuery({
    queryKey: ['workspace-detail', workspaceId],
    queryFn: () => fetchWorkspaceDetail(workspaceId),
    enabled: Boolean(workspaceId)
  })

  // Sync retention days from the live workspace record when loaded or saved.
  useEffect(() => {
    const serverDays = detailQuery.data?.workspace.retentionDays
    if (serverDays !== undefined) {
      setRetentionDays(String(serverDays))
    }
  }, [detailQuery.data?.workspace.retentionDays])

  const effectiveRole = detailQuery.data?.workspace.role ?? currentRole
  const isAdmin = effectiveRole ? hasMinimumRole({ role: effectiveRole, required: 'admin' }) : false

  const saveRetention = useMutation({
    mutationFn: () =>
      updateWorkspace({
        workspaceId,
        data: { retentionDays: Number(retentionDays) }
      }),
    onSuccess: async () => {
      setMessage(t`Retention policy saved.`)
      toast.success(
        t`Retention policy saved`,
        t({ message: `${retentionDays} days`, comment: 'Retention duration subtitle in toast' })
      )
      await queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspaceId] })
    },
    onError: (error) => {
      setMessage(error.message)
      toast.error(t`Failed to save policy`, error.message)
    }
  })

  const exportContact = useMutation({
    mutationFn: async () => {
      const payload = await api(
        `/api/v1/workspaces/${workspaceId}/contacts/${encodeURIComponent(contactId)}/gdpr/export`,
        { method: 'POST' }
      )
      const blob = new Blob([JSON.stringify(payload.export, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `subiza-gdpr-export-${contactId}.json`
      anchor.click()
      URL.revokeObjectURL(url)
    },
    onSuccess: () => {
      setMessage(t`Signed contact export archive downloaded.`)
      toast.success(t`Contact export downloaded`)
    },
    onError: (error) => {
      setMessage(error.message)
      toast.error(t`Export failed`, error.message)
    }
  })

  const eraseContact = useMutation({
    mutationFn: () =>
      api(
        `/api/v1/workspaces/${workspaceId}/contacts/${encodeURIComponent(contactId)}/gdpr/erasure`,
        { method: 'POST' }
      ),
    onSuccess: () => {
      setMessage(t`Contact PII was cryptographically erased. Aggregate analytics were preserved.`)
      toast.success(t`Contact PII erased`)
    },
    onError: (error) => {
      setMessage(error.message)
      toast.error(t`Erasure failed`, error.message)
    }
  })

  function submitRetention(event: FormEvent) {
    event.preventDefault()
    saveRetention.mutate()
  }

  return (
    <PageShell>
      <PageHeader
        title={t`Privacy & Retention`}
        description={t`Configure automated lifecycle retention and perform one-click GDPR export or cryptographic erasure.`}
        badge={
          <Badge dot pill tone="success">
            <Trans>GDPR Ready</Trans>
          </Badge>
        }
      />

      <PageContent maxWidth="md">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-primary-text" /> <Trans>Automated Retention</Trans>
            </CardTitle>
            <CardDescription>
              <Trans>
                Closed conversations older than this period are purged by the retention worker,
                including stored attachment objects.
              </Trans>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <form className="flex max-w-sm items-end gap-3" onSubmit={submitRetention}>
              <div className="flex-1">
                <Label>
                  <Trans>Retention days</Trans>
                </Label>
                <Input
                  type="number"
                  min="30"
                  max="3650"
                  disabled={!isAdmin || detailQuery.isLoading || saveRetention.isPending}
                  value={retentionDays}
                  onChange={(event) => setRetentionDays(event.target.value)}
                />
              </div>
              {isAdmin ? (
                <Button
                  type="submit"
                  disabled={!workspaceId || detailQuery.isLoading || saveRetention.isPending}
                >
                  {saveRetention.isPending ? (
                    <Trans comment="Submit button loading state while saving retention policy">
                      Saving...
                    </Trans>
                  ) : (
                    <Trans>Save Policy</Trans>
                  )}
                </Button>
              ) : null}
            </form>
            {!isAdmin ? (
              <p className="text-xs text-subtle-foreground">
                <Trans>Only workspace admins or owners can modify the retention period.</Trans>
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="h-4 w-4" /> <Trans>GDPR Contact Actions</Trans>
            </CardTitle>
            <CardDescription>
              <Trans>
                Enter a contact UUID or public contact ID. Export includes contact, conversation,
                timeline, CSAT, and attachment metadata. Erasure is irreversible.
              </Trans>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label>
                <Trans>Contact ID</Trans>
              </Label>
              <Input
                value={contactId}
                onChange={(event) => setContactId(event.target.value)}
                placeholder={t`ctt_… or UUID`}
                className="font-mono"
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="secondary"
                disabled={!contactId || exportContact.isPending}
                onClick={() => exportContact.mutate()}
              >
                <Download className="h-3.5 w-3.5" />
                <Trans>Export Contact Archive</Trans>
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={!contactId || eraseContact.isPending}
                onClick={() => setEraseConfirmOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <Trans>Erase Contact PII</Trans>
              </Button>
            </div>
            {message ? (
              <p className="rounded-lg border border-border/80 bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                {message}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <ConfirmDialog
          open={eraseConfirmOpen}
          onClose={() => setEraseConfirmOpen(false)}
          onConfirm={() => eraseContact.mutate()}
          title={t`Erase contact PII permanently?`}
          description={t`This will permanently purge this contact's PII, transcripts, identities, devices, and attachments. Aggregate analytics will be preserved.`}
          confirmLabel={t`Erase permanently`}
          tone="destructive"
          isPending={eraseContact.isPending}
        />
      </PageContent>
    </PageShell>
  )
}
