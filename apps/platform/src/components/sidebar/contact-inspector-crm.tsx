import { Trans, useLingui } from '@lingui/react/macro'
import type { ContactDetailDto, ConversationSummaryDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Ban, Building2, CheckCircle2, ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AttributesEditor } from '@/components/crm/attributes-editor'
import { ContactNotesPanel } from '@/components/crm/contact-notes-panel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  blockContact,
  fetchContactConversations,
  fetchCustomAttributes,
  unblockContact,
  updateContact
} from '@/lib/api'
import { useWorkspace } from '@/lib/workspace-context'
import { toast } from '@/stores/toast-store'

export interface InspectorCrmSectionsProps {
  workspaceId: string
  contact: ContactDetailDto
  conversation: ConversationSummaryDto | null
}

/**
 * M9 CRM upgrade for the inbox contact inspector: typed attribute editing driven by
 * the workspace's custom attribute definitions, private notes, previous conversations,
 * the block/unblock lifecycle and a company badge linking to the companies directory.
 * Sections are collapsible to respect the narrow inspector rail.
 */
export function InspectorCrmSections({
  workspaceId,
  contact,
  conversation
}: InspectorCrmSectionsProps) {
  const { t } = useLingui()
  const { currentWorkspace } = useWorkspace()
  const canWrite =
    currentWorkspace?.role === 'owner' ||
    currentWorkspace?.role === 'admin' ||
    currentWorkspace?.role === 'agent'

  return (
    <>
      {contact.companyName ? (
        <section className="space-y-1.5">
          <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
            <Trans comment="Inspector section heading for contact's company">Company</Trans>
          </p>
          <Link
            to="/companies"
            className="flex items-center gap-2 rounded-lg border border-border/75 bg-background/70 px-3 py-2 text-xs text-foreground transition-colors hover:bg-muted/60"
          >
            <Building2 className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
            <span className="min-w-0 flex-1 truncate">{contact.companyName}</span>
            <Badge>
              <Trans comment="Badge link to view company record">View</Trans>
            </Badge>
          </Link>
        </section>
      ) : null}

      <InspectorAttributesSection workspaceId={workspaceId} contact={contact} canWrite={canWrite} />

      <CollapsibleSection
        title={t({ message: 'Notes', comment: 'Collapsible inspector section for contact notes' })}
        defaultOpen={false}
      >
        <ContactNotesPanel workspaceId={workspaceId} contactId={contact.id} readOnly={!canWrite} />
      </CollapsibleSection>

      <CollapsibleSection title={t`Previous conversations`} defaultOpen={false}>
        <InspectorConversationHistory
          workspaceId={workspaceId}
          contact={contact}
          currentConversationId={conversation?.id ?? null}
        />
      </CollapsibleSection>

      {canWrite ? <InspectorBlockSection workspaceId={workspaceId} contact={contact} /> : null}
    </>
  )
}

function InspectorAttributesSection({
  workspaceId,
  contact,
  canWrite
}: {
  workspaceId: string
  contact: ContactDetailDto
  canWrite: boolean
}) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<Record<string, unknown>>(contact.attributes)
  const [dirty, setDirty] = useState(false)

  // Reset the editor when switching contacts or when fresh server data arrives clean.
  useEffect(() => {
    setDraft(contact.attributes)
    setDirty(false)
  }, [contact.attributes])

  const definitionsQuery = useQuery({
    queryKey: ['custom-attributes', workspaceId],
    queryFn: () => fetchCustomAttributes(workspaceId),
    enabled: Boolean(workspaceId)
  })
  const definitions = (definitionsQuery.data?.attributes ?? []).filter(
    (definition) => definition.scope === 'contact'
  )

  const saveMutation = useMutation({
    mutationFn: () =>
      updateContact({ workspaceId, contactId: contact.id, data: { attributes: draft } }),
    onSuccess: () => {
      setDirty(false)
      void queryClient.invalidateQueries({ queryKey: ['conversation', workspaceId] })
      void queryClient.invalidateQueries({ queryKey: ['contact-detail', workspaceId, contact.id] })
      toast.success(t`Attributes saved`)
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : t`Failed to save attributes`)
  })

  if (definitions.length === 0 && Object.keys(contact.attributes).length === 0) return null

  return (
    <CollapsibleSection
      title={t({
        message: 'Attributes',
        comment: 'Collapsible inspector section for custom contact attributes'
      })}
      defaultOpen={definitions.length > 0}
    >
      {definitions.length > 0 ? (
        <>
          <AttributesEditor
            definitions={definitions}
            values={draft}
            onChange={(values) => {
              setDraft(values)
              setDirty(true)
            }}
            disabled={!canWrite}
          />
          {canWrite && dirty ? (
            <div className="mt-2 flex justify-end">
              <Button
                type="button"
                size="xs"
                disabled={saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
              >
                {saveMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                <Trans>Save attributes</Trans>
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <p className="type-caption text-subtle-foreground">
          <Trans>No typed attributes defined — create them in Settings → Custom Attributes.</Trans>
        </p>
      )}
    </CollapsibleSection>
  )
}

function InspectorConversationHistory({
  workspaceId,
  contact,
  currentConversationId
}: {
  workspaceId: string
  contact: ContactDetailDto
  currentConversationId: string | null
}) {
  const { t } = useLingui()
  const conversationsQuery = useQuery({
    queryKey: ['contact-conversations', workspaceId, contact.id],
    queryFn: () => fetchContactConversations({ workspaceId, contactId: contact.id }),
    enabled: Boolean(workspaceId && contact.id)
  })

  const conversations = (conversationsQuery.data?.conversations ?? []).filter(
    (conv) => conv.id !== currentConversationId
  )

  if (conversationsQuery.isLoading) {
    return (
      <p className="type-caption text-subtle-foreground">
        <Trans comment="Loading placeholder for contact conversation history">Loading…</Trans>
      </p>
    )
  }
  if (conversations.length === 0) {
    return (
      <p className="type-caption text-subtle-foreground">
        <Trans>No other conversations.</Trans>
      </p>
    )
  }

  return (
    <ul className="space-y-1">
      {conversations.slice(0, 10).map((conv) => (
        <li key={conv.id}>
          <Link
            to="/inbox/$view/{-$conversationId}"
            params={{ view: 'all_open', conversationId: conv.id }}
            className="flex items-center gap-2 rounded-lg border border-border/70 px-2.5 py-1.5 text-left transition-colors hover:bg-muted/60"
          >
            <Badge>{conv.channel}</Badge>
            <div className="min-w-0 flex-1">
              <p className="truncate type-caption font-medium text-foreground">
                {conv.subject ?? t`(No subject)`}
              </p>
              <p className="truncate type-micro text-subtle-foreground">
                {conv.lastEventPreview ?? ''}
              </p>
            </div>
            <span className="shrink-0 type-micro capitalize text-subtle-foreground">
              {conv.status}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function InspectorBlockSection({
  workspaceId,
  contact
}: {
  workspaceId: string
  contact: ContactDetailDto
}) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const isBlocked = Boolean(contact.blockedAt)

  const blockMutation = useMutation({
    mutationFn: () =>
      isBlocked
        ? unblockContact({ workspaceId, contactId: contact.id })
        : blockContact({ workspaceId, contactId: contact.id, data: {} }),
    onSuccess: () => {
      setConfirming(false)
      void queryClient.invalidateQueries({ queryKey: ['conversation', workspaceId] })
      void queryClient.invalidateQueries({ queryKey: ['contact-detail', workspaceId, contact.id] })
      toast.success(isBlocked ? t`Contact unblocked` : t`Contact blocked`)
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : t`Failed to update block state`)
  })

  return (
    <section className="border-t border-border/70 pt-3">
      {isBlocked ? (
        <div className="space-y-2">
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
            <p className="type-caption font-medium text-destructive">
              <Trans>Contact is blocked</Trans>
            </p>
            <p className="type-micro text-muted-foreground">
              {contact.blockedReason ? (
                <Trans comment="Reason shown for why a contact is blocked">
                  Reason: {contact.blockedReason}
                </Trans>
              ) : (
                <Trans>Inbound messages are dropped.</Trans>
              )}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="w-full"
            disabled={blockMutation.isPending}
            onClick={() => blockMutation.mutate()}
          >
            <CheckCircle2 className="h-3 w-3" /> <Trans>Unblock contact</Trans>
          </Button>
        </div>
      ) : confirming ? (
        <div className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
          <p className="type-caption text-foreground">
            <Trans>
              Block this contact? Their inbound messages will be silently dropped on every channel.
            </Trans>
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="destructive"
              size="xs"
              disabled={blockMutation.isPending}
              onClick={() => blockMutation.mutate()}
            >
              {blockMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              <Trans>Confirm block</Trans>
            </Button>
            <Button type="button" variant="ghost" size="xs" onClick={() => setConfirming(false)}>
              <Trans comment="Button canceling block contact confirmation">Cancel</Trans>
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="w-full text-destructive"
          onClick={() => setConfirming(true)}
        >
          <Ban className="h-3 w-3" /> <Trans>Block contact</Trans>
        </Button>
      )}
    </section>
  )
}

function CollapsibleSection({
  title,
  defaultOpen,
  children
}: {
  title: string
  defaultOpen: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="border-t border-border/70 pt-3">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full cursor-pointer items-center justify-between py-1 text-left type-micro font-semibold uppercase tracking-wider text-subtle-foreground hover:text-foreground"
        aria-expanded={open}
      >
        <span>{title}</span>
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>
      {open ? <div className="mt-2">{children}</div> : null}
    </section>
  )
}
