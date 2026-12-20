import { Trans, useLingui } from '@lingui/react/macro'
import type { KbCollectionDto } from '@subiza/shared'
import { useMutation } from '@tanstack/react-query'
import { BookOpen, Plus } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { createKbCollection } from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

interface CollectionsCardProps {
  workspaceId: string | null
  collections: KbCollectionDto[]
  isLoading: boolean
  error: Error | null
  selectedCollectionId: string
  onSelectCollection: (collectionId: string) => void
  onChanged: () => Promise<void>
}

export function CollectionsCard({
  workspaceId,
  collections,
  isLoading,
  error,
  selectedCollectionId,
  onSelectCollection,
  onChanged
}: CollectionsCardProps) {
  const { t } = useLingui()
  const [title, setTitle] = useState('')
  const [visibility, setVisibility] = useState<'public' | 'private'>('public')

  const createMutation = useMutation({
    mutationFn: () =>
      createKbCollection({
        workspaceId: workspaceId ?? '',
        title: title.trim(),
        visibility
      }),
    onSuccess: async () => {
      toast.success(t`Collection created`, title.trim())
      setTitle('')
      setVisibility('public')
      await onChanged()
    },
    onError: (err) => {
      toast.error(t`Failed to create collection`, err.message)
    }
  })

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim()) return
    createMutation.mutate()
  }

  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle>
          <Trans comment="Card heading for Knowledge Base collections">Collections</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>Public help-center and private internal sections.</Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="space-y-2.5" onSubmit={handleSubmit}>
          <div>
            <Label htmlFor="kb-collection-title">
              <Trans>New collection</Trans>
            </Label>
            <Input
              id="kb-collection-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t({
                message: 'Getting Started',
                comment: 'Example collection name placeholder'
              })}
            />
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <Select
                aria-label={t`Collection visibility`}
                value={visibility}
                onChange={(event) => setVisibility(event.target.value as 'public' | 'private')}
              >
                <option value="public">
                  {t({ message: 'Public', comment: 'Collection visibility option for public' })}
                </option>
                <option value="private">
                  {t({ message: 'Private', comment: 'Collection visibility option for private' })}
                </option>
              </Select>
            </div>
            <Button
              type="submit"
              size="md"
              disabled={!workspaceId || !title.trim() || createMutation.isPending}
            >
              <Plus className="h-3.5 w-3.5" />
              {createMutation.isPending ? (
                <Trans comment="Submit button while creating a collection">Adding...</Trans>
              ) : (
                <Trans comment="Button to create a new collection">Add</Trans>
              )}
            </Button>
          </div>
        </form>

        {createMutation.error ? (
          <p className="text-xs text-destructive">{createMutation.error.message}</p>
        ) : null}
        {error ? <p className="text-xs text-destructive">{error.message}</p> : null}

        <div className="space-y-1.5" aria-busy={isLoading}>
          {isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-full rounded-lg" />
            </div>
          ) : collections.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="h-4 w-4" />}
              title={t`No collections yet`}
              description={t`Create a collection above to organize articles.`}
              className="py-6"
            />
          ) : (
            collections.map((collection) => {
              const isSelected = selectedCollectionId === collection.id
              return (
                <button
                  key={collection.id}
                  type="button"
                  onClick={() => onSelectCollection(collection.id)}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-xs transition-colors',
                    isSelected
                      ? 'border-primary/40 bg-accent font-medium text-foreground'
                      : 'border-border/70 bg-background/60 text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2 truncate">
                    <BookOpen
                      className={cn(
                        'h-3.5 w-3.5 shrink-0',
                        isSelected ? 'text-primary-text' : 'text-subtle-foreground'
                      )}
                    />
                    <span className="truncate">{collection.title}</span>
                  </span>
                  <Badge pill tone={collection.visibility === 'public' ? 'success' : 'warning'}>
                    {collection.visibility}
                  </Badge>
                </button>
              )
            })
          )}
        </div>
      </CardContent>
    </Card>
  )
}
