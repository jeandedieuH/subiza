import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Plural, Trans, useLingui } from '@lingui/react/macro'
import type { ContactSummaryDto } from '@subiza/shared'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Ban, Download, Ghost, Loader2, Search, Upload, UserPlus, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ContactDetailPanel } from '@/components/crm/contact-detail-panel'
import { ContactFormDialog } from '@/components/crm/contact-form-dialog'
import { CsvImportDialog } from '@/components/crm/csv-import-dialog'
import { MergeContactsDialog } from '@/components/crm/merge-contacts-dialog'
import { SegmentsSidebar } from '@/components/crm/segments-sidebar'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { PageHeader, PageShell } from '@/components/ui/page-shell'
import { exportContactsCsv, fetchContacts } from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

const BLOCKED_FILTER_LABELS: Record<'all' | 'unblocked' | 'blocked', MessageDescriptor> = {
  all: msg({ message: 'All', comment: 'Filter option showing all contacts' }),
  unblocked: msg({ message: 'Unblocked', comment: 'Filter option showing unblocked contacts' }),
  blocked: msg({ message: 'Blocked', comment: 'Filter option showing blocked contacts' })
}

export interface ContactsPageProps {
  workspaceId: string | null
  currentRole: string | null
  /** Deep-linked contact (e.g. /contacts/$contactId) — pre-opens the detail panel. */
  initialContactId?: string | undefined
}

/**
 * /contacts — the CRM directory. Left rail holds saved segments; the center list
 * supports search, blocked filtering, keyset-paginated infinite scroll, CSV
 * import/export; the right panel shows the selected contact's detail tabs.
 */
export function ContactsPage({
  workspaceId: workspaceIdProp,
  currentRole,
  initialContactId
}: ContactsPageProps) {
  const { t, i18n } = useLingui()
  const workspaceId = workspaceIdProp ?? ''
  const canWrite = currentRole === 'owner' || currentRole === 'admin' || currentRole === 'agent'

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [segmentId, setSegmentId] = useState<string | null>(null)
  const [showBlocked, setShowBlocked] = useState<'all' | 'blocked' | 'unblocked'>('all')
  const [includeAnonymous, setIncludeAnonymous] = useState(false)
  const [selectedContactId, setSelectedContactId] = useState<string | null>(
    initialContactId ?? null
  )
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set())
  const [bulkMergeOpen, setBulkMergeOpen] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editingContact, setEditingContact] = useState<ContactSummaryDto | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

  const filters = useMemo(
    () => ({
      ...(search ? { search } : {}),
      ...(segmentId ? { segmentId } : {}),
      ...(showBlocked !== 'all' ? { blocked: showBlocked === 'blocked' } : {}),
      ...(includeAnonymous ? { includeAnonymous: true } : {})
    }),
    [search, segmentId, showBlocked, includeAnonymous]
  )

  const contactsQuery = useInfiniteQuery({
    queryKey: ['contacts', workspaceId, filters],
    queryFn: ({ pageParam }) =>
      fetchContacts(workspaceId, {
        ...filters,
        limit: 50,
        ...(pageParam ? { cursor: pageParam } : {})
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(workspaceId)
  })

  const contacts = contactsQuery.data?.pages.flatMap((page) => page.contacts) ?? []
  const selectedContact = contacts.find((contact) => contact.id === selectedContactId) ?? null

  function toggleChecked(contactId: string) {
    setCheckedIds((current) => {
      const next = new Set(current)
      if (next.has(contactId)) next.delete(contactId)
      else next.add(contactId)
      return next
    })
  }

  const checkedContacts = contacts.filter((contact) => checkedIds.has(contact.id))

  async function handleExport() {
    setExporting(true)
    try {
      const blob = await exportContactsCsv(workspaceId, filters)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `contacts-export-${new Date().toISOString().slice(0, 10)}.csv`
      anchor.click()
      URL.revokeObjectURL(url)
      toast.success(t`Export downloaded`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t`Export failed`)
    } finally {
      setExporting(false)
    }
  }

  return (
    <PageShell>
      <PageHeader
        title={t({ message: 'Contacts', comment: 'Page title for the CRM contacts directory' })}
        description={t`CRM directory — people your workspace has talked to.`}
        actions={
          canWrite ? (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExport}
                disabled={exporting}
              >
                {exporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <Trans>Export CSV</Trans>
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                <Upload className="h-3.5 w-3.5" /> <Trans>Import CSV</Trans>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditingContact(null)
                  setFormOpen(true)
                }}
              >
                <UserPlus className="h-3.5 w-3.5" /> <Trans>New contact</Trans>
              </Button>
            </div>
          ) : undefined
        }
      />

      <div className="flex min-h-0 flex-1">
        {/* Segments rail */}
        <aside className="hidden w-48 shrink-0 border-r border-border/70 p-2 md:block">
          <SegmentsSidebar
            workspaceId={workspaceId}
            scope="contact"
            selectedSegmentId={segmentId}
            onSelectSegment={setSegmentId}
            readOnly={!canWrite}
          />
        </aside>

        {/* Directory list */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-border/70 p-3">
            <form
              className="relative min-w-0 flex-1"
              onSubmit={(e) => {
                e.preventDefault()
                setSearch(searchInput.trim())
              }}
            >
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle-foreground" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t`Search name, email or phone…`}
                className="pl-8"
                aria-label={t`Search contacts`}
              />
            </form>
            <div className="flex shrink-0 overflow-hidden rounded-md border border-border/70">
              {(['all', 'unblocked', 'blocked'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setShowBlocked(option)}
                  className={cn(
                    'cursor-pointer px-2 py-1.5 type-micro transition-colors',
                    showBlocked === option
                      ? 'bg-accent/15 font-medium text-foreground'
                      : 'text-subtle-foreground hover:text-foreground'
                  )}
                >
                  {option === 'blocked' ? (
                    <span className="flex items-center gap-1">
                      <Ban className="h-3 w-3" /> {i18n._(BLOCKED_FILTER_LABELS[option])}
                    </span>
                  ) : (
                    i18n._(BLOCKED_FILTER_LABELS[option])
                  )}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setIncludeAnonymous((prev) => !prev)}
              aria-pressed={includeAnonymous}
              title={t({
                message: 'Show anonymous visitors without name, email, or phone',
                comment: 'Tooltip for toggle button showing anonymous widget visitors in contacts'
              })}
              className={cn(
                'flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border/70 px-2 py-1.5 type-micro transition-colors',
                includeAnonymous
                  ? 'bg-accent/15 font-medium text-foreground'
                  : 'text-subtle-foreground hover:text-foreground'
              )}
            >
              <Ghost className="h-3 w-3" />
              <Trans comment="Toggle button label to include anonymous visitors in the contacts directory">
                Anonymous
              </Trans>
            </button>
          </div>

          {canWrite && checkedIds.size >= 2 ? (
            <div className="flex items-center justify-between border-b border-border/70 bg-accent/5 px-4 py-2">
              <span className="type-micro text-foreground">
                <Plural
                  value={checkedIds.size}
                  comment="Count of contacts selected for bulk action"
                  one="# contact selected"
                  other="# contacts selected"
                />
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={checkedIds.size !== 2}
                  onClick={() => setBulkMergeOpen(true)}
                  title={
                    checkedIds.size === 2
                      ? t`Merge the two selected contacts`
                      : t`Select exactly two contacts to merge`
                  }
                >
                  <Trans>Merge selected</Trans>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCheckedIds(new Set())}
                >
                  <Trans comment="Button that clears selected contacts">Clear</Trans>
                </Button>
              </div>
            </div>
          ) : null}

          <div className="min-h-0 flex-1 overflow-y-auto">
            {contactsQuery.isLoading ? (
              <p className="p-6 type-micro text-subtle-foreground">
                <Trans>Loading contacts…</Trans>
              </p>
            ) : contacts.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Users className="h-4 w-4" />}
                  title={t`No contacts found`}
                  description={
                    search || segmentId
                      ? t`Try widening the search or picking a different segment.`
                      : t`Contacts appear here when visitors write in, or import them from a CSV.`
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {contacts.map((contact) => {
                  const contactLabel =
                    contact.name ??
                    contact.primaryEmail ??
                    t({
                      message: 'contact',
                      comment: 'Fallback noun in checkbox aria-label when contact has no name'
                    })
                  return (
                    <li key={contact.id} className="flex items-center">
                      {canWrite ? (
                        <input
                          type="checkbox"
                          checked={checkedIds.has(contact.id)}
                          onChange={() => toggleChecked(contact.id)}
                          onClick={(e) => e.stopPropagation()}
                          className="ml-3 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                          aria-label={t({
                            message: `Select ${contactLabel}`,
                            comment: 'Accessible label for checkbox selecting a contact row'
                          })}
                        />
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setSelectedContactId(contact.id)}
                        className={cn(
                          'flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors',
                          selectedContactId === contact.id ? 'bg-accent/10' : 'hover:bg-muted/50'
                        )}
                      >
                        <Avatar
                          name={
                            contact.name ??
                            contact.primaryEmail ??
                            t({
                              message: 'Visitor',
                              comment: 'Fallback display name for an anonymous contact'
                            })
                          }
                          size="md"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-xs font-medium text-foreground">
                              {contact.name ??
                                t({
                                  message: 'Unnamed',
                                  comment: 'Fallback label for a contact without a name'
                                })}
                            </p>
                            {contact.blockedAt ? (
                              <Badge tone="destructive" className="px-1 py-0">
                                <Trans comment="Badge indicating a contact is blocked">
                                  Blocked
                                </Trans>
                              </Badge>
                            ) : null}
                          </div>
                          <p className="truncate type-micro text-subtle-foreground">
                            {contact.primaryEmail ?? contact.phone ?? '—'}
                          </p>
                        </div>
                        {contact.companyName ? (
                          <span className="hidden shrink-0 type-micro text-muted-foreground sm:block">
                            {contact.companyName}
                          </span>
                        ) : null}
                        <span className="shrink-0 type-micro text-subtle-foreground">
                          {formatRelative(contact.lastSeenAt, i18n)}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}

            {contactsQuery.hasNextPage ? (
              <div className="flex justify-center border-t border-border/60 p-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={contactsQuery.isFetchingNextPage}
                  onClick={() => void contactsQuery.fetchNextPage()}
                >
                  {contactsQuery.isFetchingNextPage ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  <Trans comment="Pagination button to load more contacts">Load more</Trans>
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        {/* Detail panel */}
        {selectedContactId ? (
          <aside className="hidden w-[26rem] shrink-0 border-l border-border/70 lg:flex lg:flex-col">
            <ContactDetailPanel
              workspaceId={workspaceId}
              contactId={selectedContactId}
              canWrite={canWrite}
              onEdit={() => {
                setEditingContact(selectedContact)
                setFormOpen(true)
              }}
              onDeleted={() => setSelectedContactId(null)}
            />
          </aside>
        ) : null}
      </div>

      {formOpen ? (
        <ContactFormDialog
          workspaceId={workspaceId}
          contact={editingContact}
          onClose={() => setFormOpen(false)}
        />
      ) : null}

      {bulkMergeOpen && checkedContacts.length === 2 && checkedContacts[0] ? (
        <MergeContactsDialog
          workspaceId={workspaceId}
          sourceContact={checkedContacts[0]}
          candidates={[checkedContacts[1] as ContactSummaryDto]}
          onClose={() => {
            setBulkMergeOpen(false)
            setCheckedIds(new Set())
          }}
        />
      ) : null}

      {importOpen ? (
        <CsvImportDialog
          workspaceId={workspaceId}
          onClose={() => setImportOpen(false)}
          onFinished={() => void contactsQuery.refetch()}
        />
      ) : null}
    </PageShell>
  )
}

function formatRelative(
  iso: string,
  i18n: { _: (descriptor: MessageDescriptor) => string; locale: string }
): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const diffMs = Date.now() - date.getTime()
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) {
    return i18n._(msg({ message: 'now', comment: 'Compact relative timestamp meaning just now' }))
  }
  if (minutes < 60) {
    return i18n._(
      msg({
        message: `${minutes}m`,
        comment: 'Compact relative timestamp in minutes, e.g. 5m'
      })
    )
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    return i18n._(
      msg({
        message: `${hours}h`,
        comment: 'Compact relative timestamp in hours, e.g. 3h'
      })
    )
  }
  const days = Math.floor(hours / 24)
  if (days < 30) {
    return i18n._(
      msg({
        message: `${days}d`,
        comment: 'Compact relative timestamp in days, e.g. 4d'
      })
    )
  }
  return date.toLocaleDateString(i18n.locale || undefined, { month: 'short', day: 'numeric' })
}
