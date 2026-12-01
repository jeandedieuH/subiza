import type { ContactDetailDto, ConversationSummaryDto } from '@subiza/shared'
import { Check, Copy, Globe, Mail, Tag, User } from 'lucide-react'
import { useState } from 'react'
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
    <aside className="flex w-80 shrink-0 flex-col overflow-y-auto border-l border-border-hairline bg-bg-surface">
      <div className="flex h-12 items-center justify-between border-b border-border-hairline px-4">
        <span className="text-xs font-semibold">Context Inspector</span>
        {conversation ? (
          <span className="font-mono text-[10px] text-text-muted">{conversation.id}</span>
        ) : null}
      </div>

      <div className="space-y-5 p-4">
        {contact ? (
          <>
            <section className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                Contact
              </p>
              <div className="rounded-md border border-border-hairline bg-bg-elevated p-3 space-y-1.5">
                <div className="flex items-center gap-2">
                  <User className="h-3.5 w-3.5 text-accent-primary" />
                  <span className="text-xs font-medium">{contact.name ?? 'Anonymous Visitor'}</span>
                </div>
                {contact.primaryEmail ? (
                  <div className="flex items-center gap-2 text-xs text-text-secondary">
                    <Mail className="h-3.5 w-3.5 text-text-muted" />
                    <span className="truncate">{contact.primaryEmail}</span>
                  </div>
                ) : null}
                <div className="flex items-center gap-2 text-xs text-text-secondary">
                  <Globe className="h-3.5 w-3.5 text-text-muted" />
                  <span>Locale: {contact.locale}</span>
                </div>
                <p className="font-mono text-[10px] text-text-muted">{contact.id}</p>
              </div>
            </section>

            <section className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                Verified & Linked Identities
              </p>
              <div className="space-y-1.5">
                {contact.identities.map((identity) => (
                  <div
                    key={identity.id}
                    className="flex items-center justify-between gap-2 rounded border border-border-hairline bg-bg-canvas px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="text-[10px] font-medium uppercase text-text-muted">
                        {identity.provider}
                      </p>
                      <p className="truncate font-mono text-[11px]">{identity.identifier}</p>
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
          <p className="text-xs text-text-muted">
            Select a conversation to inspect contact details.
          </p>
        )}

        {conversation ? (
          <section className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              Tags
            </p>
            <div className="flex flex-wrap gap-1.5">
              {conversation.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onUpdateTags(conversation.tags.filter((t) => t !== tag))}
                  className="inline-flex items-center gap-1 rounded border border-border-hairline bg-bg-elevated px-2 py-0.5 text-[11px] text-text-secondary hover:text-rose-400"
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
              <Button type="submit" variant="secondary" size="sm" className="h-7 text-[11px]">
                Add
              </Button>
            </form>
          </section>
        ) : null}

        <section className="space-y-2 border-t border-border-hairline pt-4">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              Embed Widget (&lt;15 KB)
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleCopySnippet}
              className="h-6 gap-1 px-1.5 text-[10px]"
            >
              {copiedSnippet ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copiedSnippet ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <pre className="overflow-x-auto rounded border border-border-hairline bg-bg-canvas p-2 font-mono text-[10px] text-text-secondary">
            {widgetSnippet}
          </pre>
        </section>
      </div>
    </aside>
  )
}
