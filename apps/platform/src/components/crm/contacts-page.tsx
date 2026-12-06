import type { ContactSummaryDto } from '@subiza/shared'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Ban, Download, Loader2, Search, Upload, UserPlus, Users } from 'lucide-react'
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
  const workspaceId = workspaceIdProp ?? ''
  const canWrite = currentRole === 'owner' || currentRole === 'admin' || currentRole === 'agent'

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [segmentId, setSegmentId] = useState<string | null>(null)
  const [showBlocked, setShowBlocked] = useState<'all' | 'blocked' | 'unblocked'>('all')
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
      ...(showBlocked !== 'all' ? { blocked: showBlocked === 'blocked' } : {})
    }),
    [search, segmentId, showBlocked]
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
      toast.success('Export downloaded')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <PageShell>
      <PageHeader
        title="Contacts"
        description="CRM directory — people your workspace has talked to."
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
                Export CSV
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                <Upload className="h-3.5 w-3.5" /> Import CSV
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditingContact(null)
                  setFormOpen(true)
                }}
              >
                <UserPlus className="h-3.5 w-3.5" /> New contact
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
                placeholder="Search name, email or phone…"
                className="pl-8"
                aria-label="Search contacts"
              />
            </form>
            <div className="flex shrink-0 overflow-hidden rounded-md border border-border/70">
              {(['all', 'unblocked', 'blocked'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setShowBlocked(option)}
                  className={cn(
                    'cursor-pointer px-2 py-1.5 type-micro capitalize transition-colors',
                    showBlocked === option
                      ? 'bg-accent/15 font-medium text-foreground'
                      : 'text-subtle-foreground hover:text-foreground'
                  )}
                >
                  {option === 'blocked' ? (
                    <span className="flex items-center gap-1">
                      <Ban className="h-3 w-3" /> Blocked
                    </span>
                  ) : (
                    option
                  )}
                </button>
              ))}
            </div>
          </div>

          {canWrite && checkedIds.size >= 2 ? (
            <div className="flex items-center justify-between border-b border-border/70 bg-accent/5 px-4 py-2">
              <span className="type-micro text-foreground">
                {checkedIds.size} contacts selected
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
                      ? 'Merge the two selected contacts'
                      : 'Select exactly two contacts to merge'
                  }
                >
                  Merge selected
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCheckedIds(new Set())}
                >
                  Clear
                </Button>
              </div>
            </div>
          ) : null}

          <div className="min-h-0 flex-1 overflow-y-auto">
            {contactsQuery.isLoading ? (
              <p className="p-6 type-micro text-subtle-foreground">Loading contacts…</p>
            ) : contacts.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Users className="h-4 w-4" />}
                  title="No contacts found"
                  description={
                    search || segmentId
                      ? 'Try widening the search or picking a different segment.'
                      : 'Contacts appear here when visitors write in, or import them from a CSV.'
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {contacts.map((contact) => (
                  <li key={contact.id} className="flex items-center">
                    {canWrite ? (
                      <input
                        type="checkbox"
                        checked={checkedIds.has(contact.id)}
                        onChange={() => toggleChecked(contact.id)}
                        onClick={(e) => e.stopPropagation()}
                        className="ml-3 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                        aria-label={`Select ${contact.name ?? contact.primaryEmail ?? 'contact'}`}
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
                      <Avatar name={contact.name ?? contact.primaryEmail ?? 'Visitor'} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-xs font-medium text-foreground">
                            {contact.name ?? 'Unnamed'}
                          </p>
                          {contact.blockedAt ? (
                            <Badge tone="destructive" className="px-1 py-0">
                              Blocked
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
                        {formatRelative(contact.lastSeenAt)}
                      </span>
                    </button>
                  </li>
                ))}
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
                  Load more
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

function formatRelative(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const diffMs = Date.now() - date.getTime()
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d`
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
