import { Trans, useLingui } from '@lingui/react/macro'
import type {
  AiTriageOutput,
  ContactDetailDto,
  ConversationPriority,
  ConversationSummaryDto
} from '@subiza/shared'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Globe,
  Mail,
  Plus,
  Sparkles,
  Tag,
  User,
  X
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { SlaInspectorCard } from '@/components/inbox/sla-indicator'
import { InspectorCrmSections } from '@/components/sidebar/contact-inspector-crm'
import { LiveCustomerCards } from '@/components/sidebar/live-customer-cards'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { fetchWorkspaceLabels, suggestTriageApi } from '@/lib/api'
import { toast } from '@/stores/toast-store'

interface ContactInspectorProps {
  workspaceId: string
  conversation: ConversationSummaryDto | null
  contact: ContactDetailDto | null
  embedded?: boolean
  onUpdateConversation?: (data: { priority?: ConversationPriority; tags?: string[] }) => void
  onUpdateTags: (tags: string[]) => void
}

export function ContactInspector({
  workspaceId,
  conversation,
  contact,
  embedded = false,
  onUpdateConversation,
  onUpdateTags
}: ContactInspectorProps) {
  const { t } = useLingui()
  const [newTag, setNewTag] = useState('')
  const [copiedKey, setCopiedKey] = useState<'snippet' | 'id' | 'email' | null>(null)
  const [isEmbedOpen, setIsEmbedOpen] = useState(false)
  const [triageState, setTriageState] = useState<{
    conversationId: string
    suggestion: AiTriageOutput
  } | null>(null)
  const tagInputRef = useRef<HTMLInputElement | null>(null)

  const triageSuggestion =
    triageState && triageState.conversationId === conversation?.id ? triageState.suggestion : null

  const triageMutation = useMutation({
    mutationFn: () => suggestTriageApi({ workspaceId, conversationId: conversation?.id ?? '' }),
    onSuccess: (res) => {
      if (conversation?.id) {
        setTriageState({ conversationId: conversation.id, suggestion: res.suggestion })
      }
    },
    onError: (err) => toast.error(t`Triage suggestion failed`, err.message)
  })

  const labelsQuery = useQuery({
    queryKey: ['workspace-labels', workspaceId],
    queryFn: () => fetchWorkspaceLabels(workspaceId),
    enabled: Boolean(workspaceId)
  })
  const managedLabels = labelsQuery.data?.labels ?? []
  const labelColorBySlug = new Map(managedLabels.map((l) => [l.slug, l.colorHex]))

  useEffect(() => {
    function handleFocusLabel() {
      window.setTimeout(() => tagInputRef.current?.focus(), 0)
    }
    window.addEventListener('subiza:focus-label', handleFocusLabel)
    return () => window.removeEventListener('subiza:focus-label', handleFocusLabel)
  }, [])

  const widgetSnippet = `<script type="module" src="${window.location.origin}/widget/loader.js" data-workspace-id="${workspaceId}" data-api-url="${window.location.origin}"></script>`

  function copyValue(key: 'snippet' | 'id' | 'email', text: string, label: string) {
    void navigator.clipboard.writeText(text)
    setCopiedKey(key)
    toast.success(
      t({
        message: `${label} copied`,
        comment: 'Toast confirming copied value; label names the copied field'
      })
    )
    window.setTimeout(() => setCopiedKey(null), 1600)
  }

  function handleAddTag(e: React.FormEvent) {
    e.preventDefault()
    if (!conversation) return
    const cleaned = newTag.trim().toLowerCase()
    if (!cleaned || conversation.tags.includes(cleaned)) {
      setNewTag('')
      return
    }
    onUpdateTags([...conversation.tags, cleaned])
    setNewTag('')
  }

  const content = (
    <>
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border/80 px-4">
        <span className="text-xs font-semibold tracking-tight text-foreground">
          <Trans>Contact Details</Trans>
        </span>
        {conversation ? (
          <button
            type="button"
            onClick={() => copyValue('id', conversation.id, t`Conversation ID`)}
            title={t`Copy conversation ID`}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-background/70 px-2 py-0.5 font-mono type-micro text-subtle-foreground transition-colors hover:text-foreground"
          >
            {copiedKey === 'id' ? (
              <Check className="h-2.5 w-2.5 text-success" />
            ) : (
              <Copy className="h-2.5 w-2.5" />
            )}
            <span className="max-w-25 truncate">{conversation.id}</span>
          </button>
        ) : null}
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {contact ? (
          <>
            {/* Contact Hero Card */}
            <section className="rounded-xl border border-border/80 bg-card p-3.5 surface-elevated space-y-3">
              <div className="flex items-center gap-3">
                <Avatar
                  name={
                    contact.name ??
                    contact.primaryEmail ??
                    t({ message: 'Visitor', comment: 'Fallback avatar name for anonymous contact' })
                  }
                  size="lg"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-foreground">
                    {contact.name ?? t`Anonymous Visitor`}
                  </p>
                  <p className="truncate font-mono type-micro text-subtle-foreground">
                    {contact.id}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5 border-t border-border/60 pt-2.5 text-xs">
                {contact.primaryEmail ? (
                  <button
                    type="button"
                    onClick={() => copyValue('email', contact.primaryEmail ?? '', t`Contact email`)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-1.5 py-1 text-left text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                    title={t`Click to copy email`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Mail className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
                      <span className="truncate">{contact.primaryEmail}</span>
                    </span>
                    {copiedKey === 'email' ? (
                      <Check className="h-3 w-3 shrink-0 text-success" />
                    ) : (
                      <Copy className="h-3 w-3 shrink-0 opacity-50" />
                    )}
                  </button>
                ) : null}
                <div className="flex items-center gap-2 px-1.5 py-0.5 text-muted-foreground">
                  <Globe className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
                  <span>
                    <Trans comment="Contact language locale code">Locale: {contact.locale}</Trans>
                  </span>
                </div>
              </div>
            </section>

            {/* Thread Metadata */}
            {conversation ? (
              <section className="space-y-2">
                <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                  <Trans>Thread Summary</Trans>
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg border border-border/70 bg-background/60 px-2.5 py-2">
                    <p className="type-micro text-subtle-foreground">
                      <Trans comment="Summary card label for conversation channel">Channel</Trans>
                    </p>
                    <p className="mt-0.5 font-mono text-xs font-medium text-foreground">
                      {conversation.channel}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/70 bg-background/60 px-2.5 py-2">
                    <p className="type-micro text-subtle-foreground">
                      <Trans comment="Summary card label for assigned agent">Assignee</Trans>
                    </p>
                    <p className="mt-0.5 truncate text-xs font-medium text-foreground">
                      {conversation.assigneeName ??
                        t({
                          message: 'Unassigned',
                          comment: 'Shown when conversation has no assigned agent'
                        })}
                    </p>
                  </div>
                </div>
              </section>
            ) : null}

            {conversation ? <SlaInspectorCard conversation={conversation} /> : null}

            {/* Verified & Linked Identities */}
            <section className="space-y-2">
              <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                <Trans>Linked Identities</Trans>
              </p>
              <div className="space-y-1.5">
                {contact.identities.map((identity) => (
                  <div
                    key={identity.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/75 bg-background/70 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="type-micro font-semibold uppercase text-subtle-foreground">
                        {identity.provider}
                      </p>
                      <p className="truncate font-mono type-caption text-foreground/90">
                        {identity.identifier}
                      </p>
                    </div>
                    <Badge pill tone={identity.verifiedAt ? 'success' : 'neutral'}>
                      {identity.verifiedAt ? (
                        <CheckCircle2 className="h-2.5 w-2.5" />
                      ) : (
                        <User className="h-2.5 w-2.5" />
                      )}
                      {identity.verifiedAt ? (
                        <Trans comment="Badge for verified contact identity">Verified</Trans>
                      ) : (
                        <Trans comment="Badge for anonymous/unverified contact identity">
                          Anon
                        </Trans>
                      )}
                    </Badge>
                  </div>
                ))}
              </div>
            </section>

            {/* M9 CRM sections: company, attributes, notes, history, blocking */}
            <InspectorCrmSections
              workspaceId={workspaceId}
              contact={contact}
              conversation={conversation}
            />
          </>
        ) : (
          <div className="rounded-xl border border-dashed border-border/80 bg-background/40 p-4 text-center text-xs text-subtle-foreground">
            <Trans>Select a conversation to inspect contact details.</Trans>
          </div>
        )}

        {conversation ? (
          <LiveCustomerCards workspaceId={workspaceId} conversationId={conversation.id} />
        ) : null}

        {conversation ? (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                <Trans>Tags &amp; AI Triage</Trans>
              </p>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={triageMutation.isPending}
                onClick={() => triageMutation.mutate()}
                className="text-primary-text"
              >
                <Sparkles className="h-3 w-3" />
                {triageMutation.isPending ? (
                  <Trans comment="Button state while AI triage analyzes thread">Analyzing...</Trans>
                ) : (
                  <Trans>Suggest Priority &amp; Labels</Trans>
                )}
              </Button>
            </div>
            {triageSuggestion ? (
              <div className="rounded-lg border border-primary/30 bg-primary-subtle/40 p-2.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground capitalize">
                    <Trans comment="Suggested conversation priority from AI triage">
                      Suggested: {triageSuggestion.priority}
                    </Trans>
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    onClick={() => {
                      const mergedTags = Array.from(
                        new Set([...conversation.tags, ...triageSuggestion.labels])
                      )
                      if (onUpdateConversation) {
                        onUpdateConversation({
                          priority: triageSuggestion.priority,
                          tags: mergedTags
                        })
                      } else {
                        onUpdateTags(mergedTags)
                      }
                      setTriageState(null)
                      toast.success(t`Applied AI triage suggestions`)
                    }}
                  >
                    <Trans comment="Button applying AI triage priority and labels">Apply</Trans>
                  </Button>
                </div>
                {triageSuggestion.labels.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {triageSuggestion.labels.map((lbl) => (
                      <Badge key={lbl} pill tone="neutral">
                        {lbl}
                      </Badge>
                    ))}
                  </div>
                ) : null}
                <p className="type-caption text-muted-foreground">{triageSuggestion.rationale}</p>
              </div>
            ) : null}
            {conversation.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {conversation.tags.map((tag) => {
                  const color = labelColorBySlug.get(tag)
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onUpdateTags(conversation.tags.filter((t) => t !== tag))}
                      className="group inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/80 bg-background/80 px-2 py-0.5 type-caption text-foreground/90 transition-colors hover:border-destructive/40 hover:bg-destructive-subtle hover:text-destructive"
                      title={t`Click to remove tag`}
                    >
                      {color ? (
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                      ) : (
                        <Tag className="h-2.5 w-2.5 text-primary-text group-hover:text-destructive" />
                      )}
                      <span>{tag}</span>
                      <X className="h-2.5 w-2.5 opacity-60" />
                    </button>
                  )
                })}
              </div>
            ) : (
              <p className="type-caption text-subtle-foreground">
                <Trans>No tags applied yet.</Trans>
              </p>
            )}
            {managedLabels.some((l) => !conversation.tags.includes(l.slug)) ? (
              <div className="flex flex-wrap gap-1">
                {managedLabels
                  .filter((l) => !conversation.tags.includes(l.slug))
                  .slice(0, 6)
                  .map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => onUpdateTags([...conversation.tags, l.slug])}
                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-dashed border-border/80 px-1.5 py-0.5 type-micro text-muted-foreground hover:border-border hover:text-foreground"
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: l.colorHex }}
                      />
                      +{l.title}
                    </button>
                  ))}
              </div>
            ) : null}
            <form onSubmit={handleAddTag} className="flex gap-1.5">
              <Input
                ref={tagInputRef}
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder={t`Add label...`}
                className="h-8 text-xs"
              />
              <Button type="submit" variant="secondary" size="xs" className="h-8">
                <Plus className="h-3 w-3" />
                <Trans comment="Button adding a label/tag to conversation">Add</Trans>
              </Button>
            </form>
          </section>
        ) : null}

        {/* Collapsible Embed Snippet */}
        <section className="border-t border-border/70 pt-3">
          <button
            type="button"
            onClick={() => setIsEmbedOpen((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between py-1 text-left type-micro font-semibold uppercase tracking-wider text-subtle-foreground hover:text-foreground"
          >
            <span>
              <Trans>Embed Web Widget (&lt;16 KB)</Trans>
            </span>
            {isEmbedOpen ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </button>

          {isEmbedOpen ? (
            <div className="mt-2 space-y-2">
              <pre className="overflow-x-auto rounded-lg border border-border/80 bg-background p-2.5 font-mono type-micro text-muted-foreground">
                {widgetSnippet}
              </pre>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => copyValue('snippet', widgetSnippet, t`Widget embed snippet`)}
                className="w-full"
              >
                {copiedKey === 'snippet' ? (
                  <Check className="h-3 w-3 text-success" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {copiedKey === 'snippet' ? (
                  <Trans>Copied snippet</Trans>
                ) : (
                  <Trans>Copy script tag</Trans>
                )}
              </Button>
            </div>
          ) : null}
        </section>
      </div>
    </>
  )

  if (embedded) {
    return (
      <section aria-label={t`Contact details`} className="flex min-h-0 flex-1 flex-col">
        {content}
      </section>
    )
  }

  return (
    <aside
      aria-label={t`Contact details`}
      className="hidden xl:flex w-78 shrink-0 flex-col border-l border-border/80 bg-card/55"
    >
      {content}
    </aside>
  )
}
