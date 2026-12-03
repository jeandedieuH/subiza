import { useMutation } from '@tanstack/react-query'
import { Download, ShieldAlert, Trash2 } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { credentials: 'include', ...init })
  if (!response.ok)
    throw new Error(
      (await response.json().catch(() => ({}))).error ?? `Request failed (${response.status})`
    )
  return response.json()
}

export function PrivacyPanel({ workspaceId }: { workspaceId: string }) {
  const [contactId, setContactId] = useState('')
  const [retentionDays, setRetentionDays] = useState('365')
  const [message, setMessage] = useState<string | null>(null)

  const saveRetention = useMutation({
    mutationFn: () =>
      api(`/api/v1/workspaces/${workspaceId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ retentionDays: Number(retentionDays) })
      }),
    onSuccess: () => setMessage('Retention policy saved.'),
    onError: (error) => setMessage(error.message)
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
    onSuccess: () => setMessage('Signed contact export archive downloaded.'),
    onError: (error) => setMessage(error.message)
  })

  const eraseContact = useMutation({
    mutationFn: () =>
      api(
        `/api/v1/workspaces/${workspaceId}/contacts/${encodeURIComponent(contactId)}/gdpr/erasure`,
        { method: 'POST' }
      ),
    onSuccess: () =>
      setMessage('Contact PII was cryptographically erased. Aggregate analytics were preserved.'),
    onError: (error) => setMessage(error.message)
  })

  function submitRetention(event: FormEvent) {
    event.preventDefault()
    saveRetention.mutate()
  }

  function runErase() {
    if (!contactId) return
    // This is intentionally an explicit second step because transcript and attachment erasure is irreversible.
    if (
      window.confirm(
        "Permanently erase this contact's PII, transcripts, identities, devices, and attachments?"
      )
    )
      eraseContact.mutate()
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <h1 className="font-semibold text-2xl">Privacy & Retention</h1>
          <p className="mt-1 text-muted-foreground text-sm">
            Configure lifecycle retention and perform one-click GDPR export or erasure for a
            contact.
          </p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Automated retention</CardTitle>
            <CardDescription>
              Closed conversations older than this period are purged by the pg-boss retention
              worker, including attachment objects.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex max-w-sm items-end gap-3" onSubmit={submitRetention}>
              <div className="flex-1">
                <Label>Retention days</Label>
                <Input
                  type="number"
                  min="30"
                  max="3650"
                  value={retentionDays}
                  onChange={(event) => setRetentionDays(event.target.value)}
                />
              </div>
              <Button type="submit" disabled={saveRetention.isPending}>
                Save
              </Button>
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4" /> GDPR contact actions
            </CardTitle>
            <CardDescription>
              Enter a contact UUID or public contact ID. Export includes contact, conversation,
              timeline, CSAT, and attachment metadata.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label>Contact ID</Label>
              <Input
                value={contactId}
                onChange={(event) => setContactId(event.target.value)}
                placeholder="ctt_… or UUID"
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="secondary"
                disabled={!contactId || exportContact.isPending}
                onClick={() => exportContact.mutate()}
              >
                <Download className="h-4 w-4" /> Export contact
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={!contactId || eraseContact.isPending}
                onClick={runErase}
              >
                <Trash2 className="h-4 w-4" /> Erase contact
              </Button>
            </div>
            {message ? <p className="text-muted-foreground text-sm">{message}</p> : null}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
