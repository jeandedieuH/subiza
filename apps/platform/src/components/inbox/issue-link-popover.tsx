import { Trans, useLingui } from '@lingui/react/macro'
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
  const { t } = useLingui()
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
          title.trim() ||
          conversationSubject ||
          t({
            message: `Customer issue: ${contactDisplayName}`,
            comment: 'Default issue title when creating from a conversation'
          })
        await createIssue(workspaceId, {
          provider,
          conversationId,
          ...(selectedConnection ? { connectionId: selectedConnection.id } : {}),
          title: nextTitle,
          body: `Customer: ${contactDisplayName}\nConversation: ${conversationId}\n\n${lastEventPreview ?? ''}`
        })
        toast.success(t`Issue created`, nextTitle)
      } else {
        if (!externalId.trim()) return
        await linkExistingIssue(workspaceId, {
          provider,
          conversationId,
          externalId: externalId.trim(),
          ...(externalUrl.trim() ? { externalUrl: externalUrl.trim() } : {})
        })
        toast.success(t`Issue linked`, externalId.trim())
      }
      setOpen(false)
      setExternalId('')
      setExternalUrl('')
    } catch (error) {
      toast.error(
        t`Issue action failed`,
        error instanceof Error ? error.message : t`Please try again.`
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
          title={t`Create or link engineering issue`}
          className="aria-expanded:border-primary/50 aria-expanded:bg-accent"
        >
          <GitBranch className="h-3 w-3" />
          <span className="hidden lg:inline">
            <Trans comment="Toolbar button to create or link an engineering issue">Issue</Trans>
          </span>
        </Button>
      }
    >
      <div className="space-y-3">
        <div>
          <div className="type-caption font-medium text-foreground">
            <Trans>Engineering issue</Trans>
          </div>
          <p className="type-micro text-subtle-foreground">
            <Trans>Create or link a Linear/GitHub issue without leaving the thread.</Trans>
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
              {nextMode === 'create' ? (
                <Trans comment="Tab to create a new engineering issue">Create</Trans>
              ) : (
                <Trans comment="Tab to link an existing engineering issue">Link existing</Trans>
              )}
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
            <span className="type-micro text-subtle-foreground">
              <Trans comment="Label for selecting integration connection">Connection</Trans>
            </span>
            <Select
              id="issue-connection-select"
              size="sm"
              value={connectionId}
              onChange={(event) => setConnectionId(event.target.value)}
            >
              <option value="">{t`Default connection`}</option>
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
            <span className="type-micro text-subtle-foreground">
              <Trans>Issue title</Trans>
            </span>
            <Input
              id="issue-title-input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={conversationSubject ?? t`Customer-reported issue`}
            />
          </label>
        ) : (
          <>
            <label htmlFor="issue-id-input" className="block space-y-1">
              <span className="type-micro text-subtle-foreground">
                <Trans>Issue identifier</Trans>
              </span>
              <Input
                id="issue-id-input"
                value={externalId}
                onChange={(event) => setExternalId(event.target.value)}
                placeholder={provider === 'github' ? 'owner/repo#123 or 123' : 'ENG-123'}
              />
            </label>
            <label htmlFor="issue-url-input" className="block space-y-1">
              <span className="type-micro text-subtle-foreground">
                <Trans>Issue URL (optional)</Trans>
              </span>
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
            <Trans>No active GitHub or Linear connection is configured for this workspace.</Trans>
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="xs" onClick={() => setOpen(false)}>
            <Trans comment="Button closing issue link popover">Cancel</Trans>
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
            {isSaving ? (
              <Trans comment="Button label while saving engineering issue">Saving…</Trans>
            ) : mode === 'create' ? (
              <Trans>Create issue</Trans>
            ) : (
              <Trans>Link issue</Trans>
            )}
          </Button>
        </div>
      </div>
    </PopoverMenu>
  )
}
