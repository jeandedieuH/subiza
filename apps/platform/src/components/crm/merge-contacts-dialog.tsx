import { Trans, useLingui } from '@lingui/react/macro'
import type { ContactSummaryDto } from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { mergeContacts } from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

export interface MergeContactsDialogProps {
  workspaceId: string
  /** The contact the merge was initiated from (pre-selected as one side). */
  sourceContact: ContactSummaryDto
  /** Candidate targets fetched by the parent (search results or directory). */
  candidates: ContactSummaryDto[]
  onClose: () => void
  onMerged?: (targetContactId: string) => void
}

/**
 * Merge modal: the source contact is folded into the chosen target. All conversations,
 * identities and notes move to the target; the source is tombstoned. This is
 * irreversible, so the target choice requires an explicit click-then-confirm.
 */
export function MergeContactsDialog({
  workspaceId,
  sourceContact,
  candidates,
  onClose,
  onMerged
}: MergeContactsDialogProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [targetId, setTargetId] = useState<string | null>(null)

  const mergeMutation = useMutation({
    mutationFn: () =>
      mergeContacts({
        workspaceId,
        data: { sourceContactId: sourceContact.id, targetContactId: targetId ?? '' }
      }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['contacts', workspaceId] })
      void queryClient.invalidateQueries({ queryKey: ['contact-detail', workspaceId] })
      void queryClient.invalidateQueries({ queryKey: ['conversations'] })
      toast.success(t`Contacts merged`)
      onMerged?.(result.contact.id)
      onClose()
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : t`Failed to merge contacts`)
  })

  const eligible = candidates.filter((candidate) => candidate.id !== sourceContact.id)

  return (
    <Dialog
      open
      onClose={onClose}
      title={t`Merge contact`}
      description={t`The merged-away contact's conversations, identities and notes move to the contact you keep. This cannot be undone.`}
      maxWidth="lg"
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-lg border border-border/70 bg-muted/40 p-3">
          <ContactChip
            contact={sourceContact}
            label={t({
              message: 'Merge away',
              comment: 'Label for the duplicate contact that will be folded into the target'
            })}
          />
          <ArrowRight className="h-4 w-4 shrink-0 text-subtle-foreground" />
          {targetId ? (
            <ContactChip
              contact={eligible.find((c) => c.id === targetId) ?? null}
              label={t({
                message: 'Keep',
                comment: 'Label for the target contact that will remain after merging'
              })}
            />
          ) : (
            <span className="type-micro text-subtle-foreground">
              <Trans>Choose the contact to keep…</Trans>
            </span>
          )}
        </div>

        <div className="max-h-64 space-y-1 overflow-y-auto">
          {eligible.length === 0 ? (
            <p className="type-micro text-subtle-foreground">
              <Trans>
                No other contacts available. Search the directory first if you expected more.
              </Trans>
            </p>
          ) : (
            eligible.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                onClick={() => setTargetId(candidate.id)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors',
                  targetId === candidate.id
                    ? 'border-accent bg-accent/10'
                    : 'border-border/70 hover:bg-muted/60'
                )}
              >
                <Avatar
                  name={
                    candidate.name ??
                    candidate.primaryEmail ??
                    t({
                      message: 'Visitor',
                      comment: 'Fallback display name for an anonymous contact'
                    })
                  }
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-foreground">
                    {candidate.name ??
                      t({
                        message: 'Unnamed',
                        comment: 'Fallback label for a contact without a name'
                      })}
                  </p>
                  <p className="truncate type-micro text-subtle-foreground">
                    {candidate.primaryEmail ?? candidate.phone ?? candidate.id}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            <Trans comment="Button to cancel merging contacts">Cancel</Trans>
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!targetId || mergeMutation.isPending}
            onClick={() => mergeMutation.mutate()}
          >
            {mergeMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            <Trans>Merge contacts</Trans>
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

function ContactChip({ contact, label }: { contact: ContactSummaryDto | null; label: string }) {
  const { t } = useLingui()
  if (!contact) return null
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Avatar
        name={
          contact.name ??
          contact.primaryEmail ??
          t({ message: 'Visitor', comment: 'Fallback display name for an anonymous contact' })
        }
        size="sm"
      />
      <div className="min-w-0">
        <p className="type-micro uppercase tracking-wide text-subtle-foreground">{label}</p>
        <p className="truncate text-xs font-medium text-foreground">
          {contact.name ??
            contact.primaryEmail ??
            t({ message: 'Unnamed', comment: 'Fallback label for a contact without a name' })}
        </p>
      </div>
    </div>
  )
}
