import type { CompanyDto } from '@subiza/shared'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Loader2, Pencil, Plus, Search, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { AttributesEditor, AttributeValueBadges } from '@/components/crm/attributes-editor'
import { SegmentsSidebar } from '@/components/crm/segments-sidebar'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { PageHeader, PageShell } from '@/components/ui/page-shell'
import { Textarea } from '@/components/ui/textarea'
import {
  createCompany,
  deleteCompany,
  fetchCompanies,
  fetchCompanyDetail,
  fetchCustomAttributes,
  updateCompany
} from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

export interface CompaniesPageProps {
  workspaceId: string | null
  currentRole: string | null
  /** Deep-linked company (e.g. /companies/$companyId) — pre-opens the detail panel. */
  initialCompanyId?: string | undefined
}

/**
 * /companies — account-level CRM view. The detail panel aggregates every linked
 * contact plus their cross-contact conversation history into one timeline entry
 * point, matching how support teams think about accounts rather than individuals.
 */
export function CompaniesPage({
  workspaceId: workspaceIdProp,
  currentRole,
  initialCompanyId
}: CompaniesPageProps) {
  const workspaceId = workspaceIdProp ?? ''
  const canWrite = currentRole === 'owner' || currentRole === 'admin' || currentRole === 'agent'
  const canDelete = currentRole === 'owner' || currentRole === 'admin'

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [segmentId, setSegmentId] = useState<string | null>(null)
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(
    initialCompanyId ?? null
  )
  const [formOpen, setFormOpen] = useState(false)
  const [editingCompany, setEditingCompany] = useState<CompanyDto | null>(null)

  const companiesQuery = useInfiniteQuery({
    queryKey: ['companies', workspaceId, { search, segmentId }],
    queryFn: ({ pageParam }) =>
      fetchCompanies(workspaceId, {
        ...(search ? { search } : {}),
        ...(segmentId ? { segmentId } : {}),
        limit: 50,
        ...(pageParam ? { cursor: pageParam } : {})
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(workspaceId)
  })

  const companies = companiesQuery.data?.pages.flatMap((page) => page.companies) ?? []

  return (
    <PageShell>
      <PageHeader
        title="Companies"
        description="Accounts built from your contacts — grouped by domain or created manually."
        actions={
          canWrite ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setEditingCompany(null)
                setFormOpen(true)
              }}
            >
              <Plus className="h-3.5 w-3.5" /> New company
            </Button>
          ) : undefined
        }
      />

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-48 shrink-0 border-r border-border/70 p-2 md:block">
          <SegmentsSidebar
            workspaceId={workspaceId}
            scope="company"
            selectedSegmentId={segmentId}
            onSelectSegment={setSegmentId}
            readOnly={!canWrite}
          />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="border-b border-border/70 p-3">
            <form
              className="relative"
              onSubmit={(e) => {
                e.preventDefault()
                setSearch(searchInput.trim())
              }}
            >
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle-foreground" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search name or domain…"
                className="pl-8"
                aria-label="Search companies"
              />
            </form>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {companiesQuery.isLoading ? (
              <p className="p-6 type-micro text-subtle-foreground">Loading companies…</p>
            ) : companies.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Building2 className="h-4 w-4" />}
                  title="No companies yet"
                  description="Create companies manually or link contacts whose email domain matches."
                />
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {companies.map((company) => (
                  <li key={company.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedCompanyId(company.id)}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors',
                        selectedCompanyId === company.id ? 'bg-accent/10' : 'hover:bg-muted/50'
                      )}
                    >
                      <Avatar name={company.name} size="md" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-foreground">
                          {company.name}
                        </p>
                        <p className="truncate type-micro text-subtle-foreground">
                          {company.domain ?? '—'}
                        </p>
                      </div>
                      {company.contactCount !== undefined ? (
                        <span className="flex shrink-0 items-center gap-1 type-micro text-subtle-foreground">
                          <Users className="h-3 w-3" />
                          {company.contactCount}
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {companiesQuery.hasNextPage ? (
              <div className="flex justify-center border-t border-border/60 p-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={companiesQuery.isFetchingNextPage}
                  onClick={() => void companiesQuery.fetchNextPage()}
                >
                  {companiesQuery.isFetchingNextPage ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  Load more
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        {selectedCompanyId ? (
          <aside className="hidden w-[26rem] shrink-0 border-l border-border/70 lg:flex lg:flex-col">
            <CompanyDetailPanel
              workspaceId={workspaceId}
              companyId={selectedCompanyId}
              canWrite={canWrite}
              canDelete={canDelete}
              onEdit={(company) => {
                setEditingCompany(company)
                setFormOpen(true)
              }}
              onDeleted={() => setSelectedCompanyId(null)}
            />
          </aside>
        ) : null}
      </div>

      {formOpen ? (
        <CompanyFormDialog
          workspaceId={workspaceId}
          company={editingCompany}
          onClose={() => setFormOpen(false)}
        />
      ) : null}
    </PageShell>
  )
}

function CompanyDetailPanel({
  workspaceId,
  companyId,
  canWrite,
  canDelete,
  onEdit,
  onDeleted
}: {
  workspaceId: string
  companyId: string
  canWrite: boolean
  canDelete: boolean
  onEdit: (company: CompanyDto) => void
  onDeleted: () => void
}) {
  const queryClient = useQueryClient()
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const detailQuery = useQuery({
    queryKey: ['company-detail', workspaceId, companyId],
    queryFn: () => fetchCompanyDetail(workspaceId, companyId),
    enabled: Boolean(workspaceId && companyId)
  })

  const attributesQuery = useQuery({
    queryKey: ['custom-attributes', workspaceId],
    queryFn: () => fetchCustomAttributes(workspaceId),
    enabled: Boolean(workspaceId)
  })
  const companyDefinitions = (attributesQuery.data?.attributes ?? []).filter(
    (definition) => definition.scope === 'company'
  )

  const deleteMutation = useMutation({
    mutationFn: () => deleteCompany({ workspaceId, companyId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['companies', workspaceId] })
      toast.success('Company deleted')
      onDeleted()
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : 'Failed to delete company')
  })

  const detail = detailQuery.data
  if (detailQuery.isLoading) {
    return <p className="p-6 type-micro text-subtle-foreground">Loading company…</p>
  }
  if (!detail) {
    return <p className="p-6 type-micro text-subtle-foreground">Company not found.</p>
  }

  const { company, contacts, conversations } = detail

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex items-start gap-3 border-b border-border/70 p-4">
        <Avatar name={company.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-foreground">{company.name}</h2>
          {company.domain ? (
            <p className="truncate type-micro text-subtle-foreground">{company.domain}</p>
          ) : null}
          {company.description ? (
            <p className="mt-1 line-clamp-2 type-micro text-muted-foreground">
              {company.description}
            </p>
          ) : null}
        </div>
        {canWrite ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onEdit(company)}>
            <Pencil className="h-3.5 w-3.5" /> Edit
          </Button>
        ) : null}
      </div>

      <div className="space-y-5 p-4">
        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold text-foreground">Attributes</h3>
          {Object.keys(company.attributes).length === 0 ? (
            <p className="type-micro text-subtle-foreground">No attributes set.</p>
          ) : (
            <AttributeValueBadges definitions={companyDefinitions} values={company.attributes} />
          )}
        </section>

        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold text-foreground">Contacts ({contacts.length})</h3>
          {contacts.length === 0 ? (
            <p className="type-micro text-subtle-foreground">
              No linked contacts. Link contacts from their profile or by matching email domain.
            </p>
          ) : (
            <ul className="space-y-1">
              {contacts.map((contact) => (
                <li
                  key={contact.id}
                  className="flex items-center gap-2 rounded-lg border border-border/70 px-2.5 py-1.5"
                >
                  <Avatar name={contact.name ?? contact.primaryEmail ?? 'Visitor'} size="xs" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate type-micro font-medium text-foreground">
                      {contact.name ?? 'Unnamed'}
                    </p>
                    <p className="truncate type-micro text-subtle-foreground">
                      {contact.primaryEmail ?? contact.phone ?? '—'}
                    </p>
                  </div>
                  {contact.blockedAt ? (
                    <Badge tone="destructive" className="px-1 py-0">
                      Blocked
                    </Badge>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold text-foreground">
            Conversations ({conversations.length})
          </h3>
          {conversations.length === 0 ? (
            <p className="type-micro text-subtle-foreground">No conversations yet.</p>
          ) : (
            <ul className="space-y-1">
              {conversations.slice(0, 20).map((conversation) => (
                <li
                  key={conversation.id}
                  className="flex items-center gap-2 rounded-lg border border-border/70 px-2.5 py-1.5"
                >
                  <Badge>{conversation.channel}</Badge>
                  <div className="min-w-0 flex-1">
                    <p className="truncate type-micro font-medium text-foreground">
                      {conversation.subject ?? '(No subject)'}
                    </p>
                    <p className="truncate type-micro text-subtle-foreground">
                      {conversation.contactName ?? conversation.contactEmail ?? ''}
                    </p>
                  </div>
                  <span className="type-micro capitalize text-subtle-foreground">
                    {conversation.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {canDelete ? (
          <section className="border-t border-border/70 pt-3">
            {confirmingDelete ? (
              <div className="flex items-center gap-2">
                <span className="type-micro text-destructive">
                  Delete this company? Contacts are kept.
                </span>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={deleteMutation.isPending}
                  onClick={() => deleteMutation.mutate()}
                >
                  Confirm
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmingDelete(false)}
                >
                  Cancel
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
                <span className="text-destructive">Delete company</span>
              </Button>
            )}
          </section>
        ) : null}
      </div>
    </div>
  )
}

function CompanyFormDialog({
  workspaceId,
  company,
  onClose
}: {
  workspaceId: string
  company: CompanyDto | null
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(company?.name ?? '')
  const [domain, setDomain] = useState(company?.domain ?? '')
  const [description, setDescription] = useState(company?.description ?? '')
  const [attributes, setAttributes] = useState<Record<string, unknown>>(company?.attributes ?? {})

  const attributesQuery = useQuery({
    queryKey: ['custom-attributes', workspaceId],
    queryFn: () => fetchCustomAttributes(workspaceId),
    enabled: Boolean(workspaceId)
  })
  const companyDefinitions = (attributesQuery.data?.attributes ?? []).filter(
    (definition) => definition.scope === 'company'
  )

  const saveMutation = useMutation({
    mutationFn: () =>
      company
        ? updateCompany({
            workspaceId,
            companyId: company.id,
            data: {
              name: name.trim(),
              domain: domain.trim() || null,
              description: description.trim() || null,
              attributes
            }
          })
        : createCompany({
            workspaceId,
            data: {
              name: name.trim(),
              domain: domain.trim() || null,
              description: description.trim() || null,
              attributes
            }
          }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['companies', workspaceId] })
      void queryClient.invalidateQueries({ queryKey: ['company-detail', workspaceId] })
      toast.success(company ? 'Company updated' : 'Company created')
      onClose()
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : 'Failed to save company')
  })

  return (
    <Dialog open onClose={onClose} title={company ? 'Edit company' : 'New company'} maxWidth="lg">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          saveMutation.mutate()
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="company-name" className="text-xs font-medium text-foreground">
              Name
            </label>
            <Input
              id="company-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Acme Inc."
              required
              maxLength={200}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="company-domain" className="text-xs font-medium text-foreground">
              Domain
            </label>
            <Input
              id="company-domain"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="acme.com"
              maxLength={255}
            />
            <p className="type-micro text-subtle-foreground">
              Contacts with matching email domains can be auto-linked.
            </p>
          </div>
        </div>
        <div className="space-y-1">
          <label htmlFor="company-description" className="text-xs font-medium text-foreground">
            Description
          </label>
          <Textarea
            id="company-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            maxLength={2000}
          />
        </div>

        {companyDefinitions.length > 0 ? (
          <div className="space-y-2 border-t border-border/70 pt-3">
            <span className="text-xs font-semibold text-foreground">Custom attributes</span>
            <AttributesEditor
              definitions={companyDefinitions}
              values={attributes}
              onChange={setAttributes}
            />
          </div>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!name.trim() || saveMutation.isPending}>
            {saveMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {company ? 'Save changes' : 'Create company'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
