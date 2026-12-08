import { useQuery } from '@tanstack/react-query'
import { GitBranch } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { PopoverMenu } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { createIssue, fetchIntegrations, linkExistingIssue } from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

interface IssueLinkPopoverProps {
  workspaceId: string
  conversationId: string
  conversationSubject: string | null
  contactDisplayName: string
  lastEventPreview: string | null
}

interface IntegrationConnectionLite {
  id: string
  provider: string
  name: string
  status: string
}

/** Inline engineering-issue workflow for the conversation toolbar. */
export function IssueLinkPopover({
  workspaceId,
  conversationId,
  conversationSubject,
  contactDisplayName,
  lastEventPreview
}: IssueLinkPopoverProps) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'create' | 'link'>('create')
  const [provider, setProvider] = useState<'github' | 'linear'>('github')
  const [connectionId, setConnectionId] = useState('')
  const [title, setTitle] = useState('')
  const [externalId, setExternalId] = useState('')
  const [externalUrl, setExternalUrl] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const integrationsQuery = useQuery({
    queryKey: ['timeline-integrations', workspaceId],
    queryFn: () => fetchIntegrations(workspaceId),
    enabled: open,
    staleTime: 30_000
  })

  const engineeringConnections = (
    (integrationsQuery.data?.connections ?? []) as IntegrationConnectionLite[]
  ).filter(
    (connection) =>
      (connection.provider === 'github' || connection.provider === 'linear') &&
      connection.status === 'active'
  )
  const providerConnections = engineeringConnections.filter(
    (connection) => connection.provider === provider
  )
  const selectedConnection = providerConnections.find(
    (connection) => connection.id === connectionId
  )

  async function submit() {
    if (isSaving) return
    setIsSaving(true)
    try {
      if (mode === 'create') {
        const nextTitle =
          title.trim() || conversationSubject || `Customer issue: ${contactDisplayName}`
        await createIssue(workspaceId, {
          provider,
          conversationId,
          ...(selectedConnection ? { connectionId: selectedConnection.id } : {}),
          title: nextTitle,
          body: `Customer: ${contactDisplayName}\nConversation: ${conversationId}\n\n${lastEventPreview ?? ''}`
        })
        toast.success('Issue created', nextTitle)
      } else {
        if (!externalId.trim()) return
        await linkExistingIssue(workspaceId, {
          provider,
          conversationId,
          externalId: externalId.trim(),
          ...(externalUrl.trim() ? { externalUrl: externalUrl.trim() } : {})
        })
        toast.success('Issue linked', externalId.trim())
      }
      setOpen(false)
      setExternalId('')
      setExternalUrl('')
    } catch (error) {
      toast.error(
        'Issue action failed',
        error instanceof Error ? error.message : 'Please try again.'
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <PopoverMenu
      open={open}
      onOpenChange={setOpen}
      align="end"
      menuClassName="w-80 p-3"
      trigger={
        <Button
          variant="secondary"
          size="xs"
          title="Create or link engineering issue"
          className="aria-expanded:border-primary/50 aria-expanded:bg-accent"
        >
          <GitBranch className="h-3 w-3" />
          <span className="hidden lg:inline">Issue</span>
        </Button>
      }
    >
      <div className="space-y-3">
        <div>
          <div className="type-caption font-medium text-foreground">Engineering issue</div>
          <p className="type-micro text-subtle-foreground">
            Create or link a Linear/GitHub issue without leaving the thread.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted/70 p-1">
          {(['create', 'link'] as const).map((nextMode) => (
            <button
              key={nextMode}
              type="button"
              onClick={() => setMode(nextMode)}
              className={cn(
                'cursor-pointer rounded-md px-2 py-1 type-caption capitalize',
                mode === nextMode
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {nextMode === 'create' ? 'Create' : 'Link existing'}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(['github', 'linear'] as const).map((nextProvider) => (
            <button
              key={nextProvider}
              type="button"
              onClick={() => {
                setProvider(nextProvider)
                setConnectionId('')
              }}
              className={cn(
                'cursor-pointer rounded-lg border px-2 py-1.5 type-caption capitalize',
                provider === nextProvider
                  ? 'border-primary/50 bg-primary-subtle/40 text-foreground'
                  : 'border-border/70 text-muted-foreground hover:text-foreground'
              )}
            >
              {nextProvider}
            </button>
          ))}
        </div>

        {providerConnections.length > 1 ? (
          <label htmlFor="issue-connection-select" className="block space-y-1">
            <span className="type-micro text-subtle-foreground">Connection</span>
            <Select
              id="issue-connection-select"
              size="sm"
              value={connectionId}
              onChange={(event) => setConnectionId(event.target.value)}
            >
              <option value="">Default connection</option>
              {providerConnections.map((connection) => (
                <option key={connection.id} value={connection.id}>
                  {connection.name}
                </option>
              ))}
            </Select>
          </label>
        ) : null}

        {mode === 'create' ? (
          <label htmlFor="issue-title-input" className="block space-y-1">
            <span className="type-micro text-subtle-foreground">Issue title</span>
            <Input
              id="issue-title-input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={conversationSubject ?? 'Customer-reported issue'}
            />
          </label>
        ) : (
          <>
            <label htmlFor="issue-id-input" className="block space-y-1">
              <span className="type-micro text-subtle-foreground">Issue identifier</span>
              <Input
                id="issue-id-input"
                value={externalId}
                onChange={(event) => setExternalId(event.target.value)}
                placeholder={provider === 'github' ? 'owner/repo#123 or 123' : 'ENG-123'}
              />
            </label>
            <label htmlFor="issue-url-input" className="block space-y-1">
              <span className="type-micro text-subtle-foreground">Issue URL (optional)</span>
              <Input
                id="issue-url-input"
                value={externalUrl}
                onChange={(event) => setExternalUrl(event.target.value)}
                placeholder="https://…"
              />
            </label>
          </>
        )}

        {engineeringConnections.length === 0 && !integrationsQuery.isLoading ? (
          <p className="rounded-lg border border-warning/40 bg-warning-subtle/40 px-2 py-1.5 type-micro text-warning-text">
            No active GitHub or Linear connection is configured for this workspace.
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="xs" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            size="xs"
            disabled={
              isSaving ||
              engineeringConnections.length === 0 ||
              (mode === 'link' && !externalId.trim())
            }
            onClick={() => void submit()}
          >
            {isSaving ? 'Saving…' : mode === 'create' ? 'Create issue' : 'Link issue'}
          </Button>
        </div>
      </div>
    </PopoverMenu>
  )
}
