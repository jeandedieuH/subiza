import { Trans, useLingui } from '@lingui/react/macro'
import type { ContactNoteDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, StickyNote, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Textarea } from '@/components/ui/textarea'
import { createContactNote, deleteContactNote, fetchContactNotes } from '@/lib/api'
import { toast } from '@/stores/toast-store'

export interface ContactNotesPanelProps {
  workspaceId: string
  contactId: string
  /** When true the composer is read-only (viewer role). */
  readOnly?: boolean
}

/**
 * Internal team notes attached to a contact — private to the workspace, never
 * visible to the customer. Notes from linked system sources (imports) are labeled.
 */
export function ContactNotesPanel({ workspaceId, contactId, readOnly }: ContactNotesPanelProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState('')

  const notesQuery = useQuery({
    queryKey: ['contact-notes', workspaceId, contactId],
    queryFn: () => fetchContactNotes({ workspaceId, contactId }),
    enabled: Boolean(workspaceId && contactId)
  })

  const createMutation = useMutation({
    mutationFn: (bodyMarkdown: string) =>
      createContactNote({ workspaceId, contactId, data: { bodyMarkdown } }),
    onSuccess: () => {
      setDraft('')
      void queryClient.invalidateQueries({ queryKey: ['contact-notes', workspaceId, contactId] })
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : t`Failed to add note`)
  })

  const deleteMutation = useMutation({
    mutationFn: (noteId: string) => deleteContactNote({ workspaceId, contactId, noteId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['contact-notes', workspaceId, contactId] })
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : t`Failed to delete note`)
  })

  const notes = notesQuery.data?.notes ?? []

  return (
    <div className="space-y-4">
      {!readOnly ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            const body = draft.trim()
            if (!body || createMutation.isPending) return
            createMutation.mutate(body)
          }}
        >
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t`Add a private note about this contact…`}
            rows={3}
            aria-label={t`New note`}
          />
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={!draft.trim() || createMutation.isPending}>
              {createMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <Trans>Add note</Trans>
            </Button>
          </div>
        </form>
      ) : null}

      {notesQuery.isLoading ? (
        <p className="type-micro text-subtle-foreground">
          <Trans>Loading notes…</Trans>
        </p>
      ) : notes.length === 0 ? (
        <EmptyState
          icon={<StickyNote className="h-4 w-4" />}
          title={t`No notes yet`}
          description={t`Private team notes about this contact appear here.`}
        />
      ) : (
        <ul className="space-y-2.5">
          {notes.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              canDelete={!readOnly}
              deleting={deleteMutation.isPending}
              onDelete={() => deleteMutation.mutate(note.id)}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function NoteCard({
  note,
  canDelete,
  deleting,
  onDelete
}: {
  note: ContactNoteDto
  canDelete: boolean
  deleting: boolean
  onDelete: () => void
}) {
  const { t, i18n } = useLingui()
  return (
    <li className="rounded-lg border border-border/70 bg-card/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 type-micro text-subtle-foreground">
          <span className="font-medium text-foreground">
            {note.authorName ??
              t({ message: 'System', comment: 'Author name shown for automated system notes' })}
          </span>
          <span>·</span>
          <time dateTime={note.createdAt}>{formatNoteDate(note.createdAt, i18n.locale)}</time>
          {note.source !== 'agent' ? (
            <span className="rounded border border-border/70 bg-muted/60 px-1 capitalize">
              {note.source}
            </span>
          ) : null}
        </div>
        {canDelete ? (
          <button
            type="button"
            onClick={onDelete}
            disabled={deleting}
            className="cursor-pointer text-subtle-foreground transition-colors hover:text-destructive disabled:opacity-50"
            aria-label={t`Delete note`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-foreground">
        {note.bodyMarkdown}
      </p>
    </li>
  )
}

function formatNoteDate(iso: string, locale?: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(locale || undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}
