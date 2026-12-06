import { type KbArticleSummaryDto, type KbCollectionDto, safeHref } from '@subiza/shared'
import { useMutation } from '@tanstack/react-query'
import { ExternalLink, FileText, Send } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { createKbArticle } from '@/lib/api'
import { toast } from '@/stores/toast-store'

interface ArticlesCardProps {
  workspaceId: string | null
  workspaceSlug: string | null
  collections: KbCollectionDto[]
  articles: KbArticleSummaryDto[]
  isLoading: boolean
  error: Error | null
  selectedCollectionId: string
  onChanged: () => Promise<void>
}

export function ArticlesCard({
  workspaceId,
  workspaceSlug,
  collections,
  articles,
  isLoading,
  error,
  selectedCollectionId,
  onChanged
}: ArticlesCardProps) {
  const [title, setTitle] = useState('')
  const [markdown, setMarkdown] = useState('')
  const [status, setStatus] = useState<'draft' | 'published'>('published')

  const createMutation = useMutation({
    mutationFn: () =>
      createKbArticle({
        workspaceId: workspaceId ?? '',
        collectionId: selectedCollectionId,
        title: title.trim(),
        contentMarkdown: markdown,
        status
      }),
    onSuccess: async () => {
      toast.success(status === 'published' ? 'Article published' : 'Draft saved', title.trim())
      setTitle('')
      setMarkdown('')
      await onChanged()
    },
    onError: (err) => {
      toast.error('Failed to save article', err.message)
    }
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    createMutation.mutate()
  }

  const canSubmit =
    Boolean(workspaceId) &&
    Boolean(selectedCollectionId) &&
    title.trim().length > 1 &&
    markdown.trim().length > 0 &&
    !createMutation.isPending

  return (
    <Card>
      <CardHeader>
        <CardTitle>Articles</CardTitle>
        <CardDescription>
          Markdown articles are rendered, chunked, and embedded asynchronously for AI retrieval.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <form className="space-y-3" onSubmit={handleSubmit}>
          <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
            <div>
              <Label htmlFor="kb-article-title">Title</Label>
              <Input
                id="kb-article-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Getting started"
              />
            </div>
            <div>
              <Label htmlFor="kb-article-status">Status</Label>
              <Select
                id="kb-article-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as 'draft' | 'published')}
              >
                <option value="published">Published</option>
                <option value="draft">Draft</option>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="kb-article-markdown">Markdown</Label>
            <Textarea
              id="kb-article-markdown"
              mono
              value={markdown}
              onChange={(event) => setMarkdown(event.target.value)}
              rows={8}
              placeholder="# Getting started&#10;&#10;Explain how customers configure..."
            />
          </div>
          {createMutation.error ? (
            <p className="text-xs text-destructive">{createMutation.error.message}</p>
          ) : null}
          <Button type="submit" disabled={!canSubmit}>
            <Send className="h-3.5 w-3.5" />
            {createMutation.isPending
              ? 'Saving...'
              : status === 'published'
                ? 'Publish Article'
                : 'Save Draft'}
          </Button>
        </form>

        <div className="space-y-2.5 border-t border-border/70 pt-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-foreground">Latest articles</p>
            <Badge pill>{articles.length}</Badge>
          </div>
          {error ? <p className="text-xs text-destructive">{error.message}</p> : null}

          <div className="space-y-1.5" aria-busy={isLoading}>
            {isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-12 w-full rounded-lg" />
                <Skeleton className="h-12 w-full rounded-lg" />
              </div>
            ) : articles.length === 0 ? (
              <EmptyState
                icon={<FileText className="h-4 w-4" />}
                title="No articles yet"
                description="Write an article above or ingest a GitHub / URL / PDF source."
                className="py-6"
              />
            ) : (
              <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                {articles.slice(0, 20).map((article) => {
                  const collection = collections.find((item) => item.id === article.collectionId)
                  const previewHref = workspaceSlug
                    ? `/help/${workspaceSlug}/articles/${article.slug}`
                    : null
                  return (
                    <div
                      key={article.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 truncate font-medium text-foreground">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
                          <span className="truncate">{article.title}</span>
                        </p>
                        <p className="mt-0.5 truncate type-caption text-subtle-foreground">
                          {collection?.title ?? 'Unknown collection'} ·{' '}
                          <span className="font-mono">{article.slug}</span>
                        </p>
                      </div>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <Badge pill tone={article.status === 'published' ? 'success' : 'neutral'}>
                          {article.status}
                        </Badge>
                        {safeHref(previewHref) && article.status === 'published' ? (
                          <a
                            href={safeHref(previewHref) ?? undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground"
                            aria-label={`Preview ${article.title}`}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ) : null}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
