import type { ContactDetailDto, ConversationSummaryDto } from '@subiza/shared'
import { Check, Copy, Globe, Mail, Tag, User } from 'lucide-react'
import { useState } from 'react'
import { LiveCustomerCards } from '@/components/sidebar/live-customer-cards'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

interface ContactInspectorProps {
  workspaceId: string
  conversation: ConversationSummaryDto | null
  contact: ContactDetailDto | null
  onUpdateTags: (tags: string[]) => void
}

export function ContactInspector({
  workspaceId,
  conversation,
  contact,
  onUpdateTags
}: ContactInspectorProps) {
  const [newTag, setNewTag] = useState('')
  const [copiedSnippet, setCopiedSnippet] = useState(false)

  const widgetSnippet = `<script type="module" src="${window.location.origin}/widget/loader.js" data-workspace-id="${workspaceId}" data-api-url="${window.location.origin}"></script>`

  function handleCopySnippet() {
    void navigator.clipboard.writeText(widgetSnippet)
    setCopiedSnippet(true)
    window.setTimeout(() => setCopiedSnippet(false), 1800)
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

  return (
    <aside className="flex w-80 shrink-0 flex-col overflow-y-auto border-l border-border bg-card">
      <div className="flex h-12 items-center justify-between border-b border-border px-4">
        <span className="text-xs font-semibold">Context Inspector</span>
        {conversation ? (
          <span className="font-mono type-micro text-subtle-foreground">{conversation.id}</span>
        ) : null}
      </div>

      <div className="space-y-5 p-4">
        {contact ? (
          <>
            <section className="space-y-2">
              <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                Contact
              </p>
              <div className="rounded-md border border-border bg-muted p-3 space-y-1.5">
                <div className="flex items-center gap-2">
                  <User className="h-3.5 w-3.5 text-primary-text" />
                  <span className="text-xs font-medium">{contact.name ?? 'Anonymous Visitor'}</span>
                </div>
                {contact.primaryEmail ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Mail className="h-3.5 w-3.5 text-subtle-foreground" />
                    <span className="truncate">{contact.primaryEmail}</span>
                  </div>
                ) : null}
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Globe className="h-3.5 w-3.5 text-subtle-foreground" />
                  <span>Locale: {contact.locale}</span>
                </div>
                <p className="font-mono type-micro text-subtle-foreground">{contact.id}</p>
              </div>
            </section>

            <section className="space-y-2">
              <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                Verified & Linked Identities
              </p>
              <div className="space-y-1.5">
                {contact.identities.map((identity) => (
                  <div
                    key={identity.id}
                    className="flex items-center justify-between gap-2 rounded border border-border bg-background px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="type-micro font-medium uppercase text-subtle-foreground">
                        {identity.provider}
                      </p>
                      <p className="truncate font-mono type-caption">{identity.identifier}</p>
                    </div>
                    <Badge tone={identity.verifiedAt ? 'success' : 'neutral'}>
                      {identity.verifiedAt ? 'Verified' : 'Anon'}
                    </Badge>
                  </div>
                ))}
              </div>
            </section>
          </>
        ) : (
          <p className="text-xs text-subtle-foreground">
            Select a conversation to inspect contact details.
          </p>
        )}

        {conversation ? (
          <LiveCustomerCards workspaceId={workspaceId} conversationId={conversation.id} />
        ) : null}

        {conversation ? (
          <section className="space-y-2">
            <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
              Tags
            </p>
            <div className="flex flex-wrap gap-1.5">
              {conversation.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onUpdateTags(conversation.tags.filter((t) => t !== tag))}
                  className="inline-flex items-center gap-1 rounded border border-border bg-muted px-2 py-0.5 type-caption text-muted-foreground hover:text-destructive"
                  title="Click to remove tag"
                >
                  <Tag className="h-2.5 w-2.5" />
                  {tag}
                </button>
              ))}
            </div>
            <form onSubmit={handleAddTag} className="flex gap-1.5">
              <Input
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="Add label..."
                className="h-7 text-xs"
              />
              <Button type="submit" variant="secondary" size="sm" className="h-7 type-caption">
                Add
              </Button>
            </form>
          </section>
        ) : null}

        <section className="space-y-2 border-t border-border pt-4">
          <div className="flex items-center justify-between">
            <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
              Embed Widget (&lt;15 KB)
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleCopySnippet}
              className="h-6 gap-1 px-1.5 type-micro"
            >
              {copiedSnippet ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copiedSnippet ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <pre className="overflow-x-auto rounded border border-border bg-background p-2 font-mono type-micro text-muted-foreground">
            {widgetSnippet}
          </pre>
        </section>
      </div>
    </aside>
  )
}
