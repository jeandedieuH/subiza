import { Trans, useLingui } from '@lingui/react/macro'
import type { ContactSummaryDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  Ban,
  Building2,
  CheckCircle2,
  GitMerge,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Trash2
} from 'lucide-react'
import { useState } from 'react'
import { AttributeValueBadges } from '@/components/crm/attributes-editor'
import { ContactNotesPanel } from '@/components/crm/contact-notes-panel'
import { MergeContactsDialog } from '@/components/crm/merge-contacts-dialog'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  blockContact,
  deleteContact,
  fetchContactConversations,
  fetchContactDetail,
  fetchContacts,
  fetchCustomAttributes,
  unblockContact
} from '@/lib/api'
import { toast } from '@/stores/toast-store'

export interface ContactDetailPanelProps {
  workspaceId: string
  contactId: string
  canWrite: boolean
  onEdit?: () => void
  onDeleted?: () => void
}

/**
 * Tabbed contact detail: overview (identity, company, block state), notes,
 * conversations. The block/unblock lifecycle and merge entry-points live here so
 * both the /contacts directory and (later) the inbox inspector share one surface.
 */
export function ContactDetailPanel({
  workspaceId,
  contactId,
  canWrite,
  onEdit,
  onDeleted
}: ContactDetailPanelProps) {
  const { t, i18n } = useLingui()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [tab, setTab] = useState('overview')
  const [mergeOpen, setMergeOpen] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [blockReason, setBlockReason] = useState('')
  const [blockDialogOpen, setBlockDialogOpen] = useState(false)

  const detailQuery = useQuery({
    queryKey: ['contact-detail', workspaceId, contactId],
    queryFn: () => fetchContactDetail(workspaceId, contactId),
    enabled: Boolean(workspaceId && contactId)
  })
  const contact = detailQuery.data?.contact

  const attributesQuery = useQuery({
    queryKey: ['custom-attributes', workspaceId],
    queryFn: () => fetchCustomAttributes(workspaceId),
    enabled: Boolean(workspaceId)
  })
  const contactDefinitions = (attributesQuery.data?.attributes ?? []).filter(
    (definition) => definition.scope === 'contact'
  )

  const conversationsQuery = useQuery({
    queryKey: ['contact-conversations', workspaceId, contactId],
    queryFn: () => fetchContactConversations({ workspaceId, contactId }),
    enabled: Boolean(workspaceId && contactId) && tab === 'conversations'
  })

  // Candidates for the merge modal: the current directory page. Good enough for the
  // common case (duplicates surface near each other when sorted/searched).
  const directoryQuery = useQuery({
    queryKey: ['contacts', workspaceId, 'merge-candidates'],
    queryFn: () => fetchContacts(workspaceId, { limit: 100 }),
    enabled: mergeOpen
  })

  const blockMutation = useMutation({
    mutationFn: () =>
      contact?.blockedAt
        ? unblockContact({ workspaceId, contactId })
        : blockContact({
            workspaceId,
            contactId,
            data: { reason: blockReason.trim() || undefined }
          }),
    onSuccess: () => {
      setBlockDialogOpen(false)
      setBlockReason('')
      void queryClient.invalidateQueries({ queryKey: ['contact-detail', workspaceId, contactId] })
      void queryClient.invalidateQueries({ queryKey: ['contacts', workspaceId] })
      toast.success(contact?.blockedAt ? t`Contact unblocked` : t`Contact blocked`)
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : t`Action failed`)
  })

  const deleteMutation = useMutation({
    mutationFn: () => deleteContact({ workspaceId, contactId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['contacts', workspaceId] })
      toast.success(t`Contact deleted`)
      onDeleted?.()
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : t`Failed to delete contact`)
  })

  if (detailQuery.isLoading) {
    return (
      <p className="p-6 type-micro text-subtle-foreground">
        <Trans>Loading contact…</Trans>
      </p>
    )
  }
  if (!contact) {
    return (
      <p className="p-6 type-micro text-subtle-foreground">
        <Trans>Contact not found.</Trans>
      </p>
    )
  }

  const isBlocked = Boolean(contact.blockedAt)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <div className="flex items-start gap-3 border-b border-border/70 p-4">
        <Avatar
          name={
            contact.name ??
            contact.primaryEmail ??
            t({ message: 'Visitor', comment: 'Fallback display name for an anonymous contact' })
          }
          size="lg"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-foreground">
              {contact.name ?? t`Unnamed contact`}
            </h2>
            {isBlocked ? (
              <Badge tone="destructive">
                <Trans comment="Badge indicating a contact is blocked">Blocked</Trans>
              </Badge>
            ) : null}
          </div>
          <p className="truncate font-mono type-micro text-subtle-foreground">{contact.id}</p>
          {contact.companyName ? (
            <p className="mt-0.5 flex items-center gap-1 type-micro text-muted-foreground">
              <Building2 className="h-3 w-3" /> {contact.companyName}
            </p>
          ) : null}
        </div>
        {canWrite ? (
          <div className="flex shrink-0 items-center gap-1">
            {onEdit ? (
              <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
                <Pencil className="h-3.5 w-3.5" />{' '}
                <Trans comment="Button to edit the selected contact">Edit</Trans>
              </Button>
            ) : null}
            <Button type="button" variant="ghost" size="sm" onClick={() => setMergeOpen(true)}>
              <GitMerge className="h-3.5 w-3.5" />{' '}
              <Trans comment="Button to merge the selected contact with another">Merge</Trans>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                if (isBlocked) blockMutation.mutate()
                else setBlockDialogOpen(true)
              }}
            >
              {isBlocked ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />{' '}
                  <Trans comment="Button to unblock a blocked contact">Unblock</Trans>
                </>
              ) : (
                <>
                  <Ban className="h-3.5 w-3.5" />{' '}
                  <Trans comment="Button to block a contact">Block</Trans>
                </>
              )}
            </Button>
          </div>
        ) : null}
      </div>

      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col space-y-0">
        <div className="border-b border-border/70 px-4 pt-2">
          <TabsList>
            <TabsTrigger value="overview">
              <Trans comment="Contact detail tab showing profile overview">Overview</Trans>
            </TabsTrigger>
            <TabsTrigger value="notes">
              <Trans comment="Contact detail tab showing internal team notes">Notes</Trans>
            </TabsTrigger>
            <TabsTrigger value="conversations">
              <Trans comment="Contact detail tab showing conversation history">Conversations</Trans>
            </TabsTrigger>
          </TabsList>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {tab === 'overview' ? (
            <div className="space-y-5">
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <DetailRow
                  icon={<Mail className="h-3.5 w-3.5" />}
                  label={t({
                    message: 'Email',
                    comment: 'Contact profile field label for email address'
                  })}
                  value={contact.primaryEmail}
                />
                <DetailRow
                  icon={<Phone className="h-3.5 w-3.5" />}
                  label={t({
                    message: 'Phone',
                    comment: 'Contact profile field label for phone number'
                  })}
                  value={contact.phone}
                />
                <DetailRow
                  icon={<MapPin className="h-3.5 w-3.5" />}
                  label={t({
                    message: 'Location',
                    comment: 'Contact profile field label for location'
                  })}
                  value={contact.location}
                />
                <DetailRow
                  label={t({
                    message: 'Locale',
                    comment: 'Contact profile field label for preferred language/locale'
                  })}
                  value={contact.locale}
                />
                <DetailRow
                  label={t({
                    message: 'Timezone',
                    comment: 'Contact profile field label for timezone'
                  })}
                  value={contact.timezone}
                />
                <DetailRow
                  label={t`First seen`}
                  value={formatDate(contact.firstSeenAt, i18n.locale)}
                />
                <DetailRow
                  label={t`Last seen`}
                  value={formatDate(contact.lastSeenAt, i18n.locale)}
                />
              </dl>

              {Object.keys(contact.socialProfiles ?? {}).length > 0 ? (
                <section className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-foreground">
                    <Trans>Social profiles</Trans>
                  </h3>
                  <ul className="space-y-1">
                    {Object.entries(contact.socialProfiles ?? {}).map(([network, handle]) => (
                      <li key={network} className="type-micro text-muted-foreground">
                        <span className="font-medium capitalize text-foreground">{network}:</span>{' '}
                        {handle}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              <section className="space-y-1.5">
                <h3 className="text-xs font-semibold text-foreground">
                  <Trans comment="Section heading for contact custom attributes">Attributes</Trans>
                </h3>
                {Object.keys(contact.attributes).length === 0 ? (
                  <p className="type-micro text-subtle-foreground">
                    <Trans>No attributes set.</Trans>
                  </p>
                ) : (
                  <>
                    <AttributeValueBadges
                      definitions={contactDefinitions}
                      values={contact.attributes}
                    />
                    <dl className="mt-2 space-y-1">
                      {Object.entries(contact.attributes)
                        .filter(([key]) => !contactDefinitions.some((d) => d.key === key))
                        .map(([key, value]) => (
                          <div key={key} className="flex gap-2 type-micro">
                            <dt className="w-32 shrink-0 truncate font-mono text-subtle-foreground">
                              {key}
                            </dt>
                            <dd className="min-w-0 flex-1 truncate text-foreground">
                              {typeof value === 'string' ? value : JSON.stringify(value)}
                            </dd>
                          </div>
                        ))}
                    </dl>
                  </>
                )}
              </section>

              <section className="space-y-1.5">
                <h3 className="text-xs font-semibold text-foreground">
                  <Trans comment="Section heading for contact identity providers">Identities</Trans>
                </h3>
                <ul className="space-y-1">
                  {contact.identities.map((identity) => (
                    <li
                      key={identity.id}
                      className="flex items-center gap-2 type-micro text-muted-foreground"
                    >
                      <Badge>{identity.provider}</Badge>
                      <span className="truncate font-mono">{identity.identifier}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {isBlocked ? (
                <section className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                  <h3 className="text-xs font-semibold text-destructive">
                    <Trans comment="Heading for the blocked contact notice box">Blocked</Trans>
                  </h3>
                  <p className="mt-1 type-micro text-muted-foreground">
                    {contact.blockedReason ? (
                      <Trans>
                        Reason: {contact.blockedReason} Inbound messages from this contact are
                        silently dropped.
                      </Trans>
                    ) : (
                      <Trans>
                        No reason recorded. Inbound messages from this contact are silently dropped.
                      </Trans>
                    )}
                  </p>
                </section>
              ) : null}

              {canWrite ? (
                <section className="border-t border-border/70 pt-3">
                  {confirmingDelete ? (
                    <div className="flex items-center gap-2">
                      <span className="type-micro text-destructive">
                        <Trans>Delete this contact permanently?</Trans>
                      </span>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate()}
                      >
                        <Trans>Confirm delete</Trans>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmingDelete(false)}
                      >
                        <Trans comment="Button to cancel contact deletion">Cancel</Trans>
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmingDelete(true)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      <span className="text-destructive">
                        <Trans>Delete contact</Trans>
                      </span>
                    </Button>
                  )}
                </section>
              ) : null}
            </div>
          ) : null}

          {tab === 'notes' ? (
            <ContactNotesPanel
              workspaceId={workspaceId}
              contactId={contactId}
              readOnly={!canWrite}
            />
          ) : null}

          {tab === 'conversations' ? (
            <div className="space-y-1.5">
              {conversationsQuery.isLoading ? (
                <p className="type-micro text-subtle-foreground">
                  <Trans>Loading conversations…</Trans>
                </p>
              ) : (conversationsQuery.data?.conversations ?? []).length === 0 ? (
                <p className="type-micro text-subtle-foreground">
                  <Trans>No conversations yet.</Trans>
                </p>
              ) : (
                (conversationsQuery.data?.conversations ?? []).map((conversation) => (
                  <button
                    key={conversation.id}
                    type="button"
                    onClick={() =>
                      void navigate({
                        to: '/inbox/$view/{-$conversationId}',
                        params: { view: 'all_open', conversationId: conversation.id }
                      })
                    }
                    className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-border/70 px-3 py-2 text-left transition-colors hover:bg-muted/60"
                  >
                    <Badge>{conversation.channel}</Badge>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-foreground">
                        {conversation.subject ??
                          t({
                            message: '(No subject)',
                            comment: 'Fallback title for a conversation without a subject'
                          })}
                      </p>
                      <p className="truncate type-micro text-subtle-foreground">
                        {conversation.lastEventPreview ?? ''}
                      </p>
                    </div>
                    <span className="type-micro capitalize text-subtle-foreground">
                      {conversation.status}
                    </span>
                  </button>
                ))
              )}
            </div>
          ) : null}
        </div>
      </Tabs>

      {/* Merge modal */}
      {mergeOpen && contact ? (
        <MergeContactsDialog
          workspaceId={workspaceId}
          sourceContact={contact as unknown as ContactSummaryDto}
          candidates={directoryQuery.data?.contacts ?? []}
          onClose={() => setMergeOpen(false)}
          onMerged={() => onDeleted?.()}
        />
      ) : null}

      {/* Block dialog — collects an optional reason */}
      {blockDialogOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-4 shadow-xl">
            <h3 className="text-sm font-semibold text-foreground">
              <Trans>Block contact</Trans>
            </h3>
            <p className="mt-1 type-micro text-muted-foreground">
              <Trans>
                Inbound messages from this contact will be silently dropped across all channels.
              </Trans>
            </p>
            <textarea
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              placeholder={t`Reason (optional) — e.g. spam, abuse`}
              rows={2}
              maxLength={500}
              className="mt-3 w-full rounded-md border border-border/70 bg-background px-2 py-1.5 text-xs"
              aria-label={t`Block reason`}
            />
            <div className="mt-3 flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setBlockDialogOpen(false)}
              >
                <Trans comment="Button to cancel blocking a contact">Cancel</Trans>
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={blockMutation.isPending}
                onClick={() => blockMutation.mutate()}
              >
                {blockMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <Trans>Block contact</Trans>
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function DetailRow({
  icon,
  label,
  value
}: {
  icon?: React.ReactNode
  label: string
  value: string | null | undefined
}) {
  return (
    <div className="space-y-0.5">
      <dt className="flex items-center gap-1 type-micro uppercase tracking-wide text-subtle-foreground">
        {icon}
        {label}
      </dt>
      <dd className="truncate text-xs text-foreground">{value || '—'}</dd>
    </div>
  )
}

function formatDate(iso: string, locale?: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString(locale || undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })
}
