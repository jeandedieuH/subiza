import type { KbCollectionDto } from '@subiza/shared'
import { useMutation } from '@tanstack/react-query'
import { BookOpen, Plus } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createKbCollection } from '@/lib/api'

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
      setTitle('')
      setVisibility('public')
      await onChanged()
    }
  })

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim()) return
    createMutation.mutate()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Collections</CardTitle>
        <CardDescription>Public and private help-center sections.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form className="space-y-2" onSubmit={handleSubmit}>
          <div>
            <Label htmlFor="kb-collection-title">New collection</Label>
            <Input
              id="kb-collection-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Getting Started"
            />
          </div>
          <div className="flex gap-2">
            <select
              aria-label="Collection visibility"
              value={visibility}
              onChange={(event) => setVisibility(event.target.value as 'public' | 'private')}
              className="h-9 flex-1 rounded-md border border-border bg-background px-2 text-xs"
            >
              <option value="public">Public</option>
              <option value="private">Private</option>
            </select>
            <Button
              type="submit"
              disabled={!workspaceId || !title.trim() || createMutation.isPending}
            >
              <Plus className="h-3.5 w-3.5" />
              {createMutation.isPending ? 'Adding...' : 'Add'}
            </Button>
          </div>
        </form>

        {createMutation.error ? (
          <p className="text-xs text-destructive">{createMutation.error.message}</p>
        ) : null}
        {error ? <p className="text-xs text-destructive">{error.message}</p> : null}

        <div
          className="divide-y divide-border rounded-md border border-border"
          aria-busy={isLoading}
        >
          {collections.map((collection) => (
            <button
              key={collection.id}
              type="button"
              onClick={() => onSelectCollection(collection.id)}
              className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors ${
                selectedCollectionId === collection.id
                  ? 'bg-accent font-medium text-accent-foreground'
                  : 'hover:bg-accent/60'
              }`}
            >
              <span className="min-w-0 truncate">
                <BookOpen className="mr-2 inline h-3.5 w-3.5" />
                {collection.title}
              </span>
              <Badge tone={collection.visibility === 'public' ? 'success' : 'warning'}>
                {collection.visibility}
              </Badge>
            </button>
          ))}
          {collections.length === 0 && !isLoading ? (
            <p className="px-3 py-4 text-center text-xs text-subtle-foreground">
              No collections yet. Create one to publish your first article.
            </p>
          ) : null}
          {isLoading ? (
            <p className="px-3 py-4 text-center text-xs text-subtle-foreground">
              Loading collections...
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
