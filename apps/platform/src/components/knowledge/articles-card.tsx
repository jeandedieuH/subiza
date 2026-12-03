import type { KbArticleSummaryDto, KbCollectionDto } from '@subiza/shared'
import { useMutation } from '@tanstack/react-query'
import { ExternalLink, FileText, Send } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createKbArticle } from '@/lib/api'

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
      setTitle('')
      setMarkdown('')
      await onChanged()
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
          Markdown articles are rendered, chunked, and embedded asynchronously.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="space-y-3" onSubmit={handleSubmit}>
          <div className="grid grid-cols-2 gap-3">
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
              <select
                id="kb-article-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as 'draft' | 'published')}
                className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
              >
                <option value="published">Published</option>
                <option value="draft">Draft</option>
              </select>
            </div>
          </div>
          <div>
            <Label htmlFor="kb-article-markdown">Markdown</Label>
            <textarea
              id="kb-article-markdown"
              value={markdown}
              onChange={(event) => setMarkdown(event.target.value)}
              rows={8}
              placeholder="# Getting started"
              className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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

        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium">Latest articles</p>
            {isLoading ? (
              <span className="type-caption text-subtle-foreground">Loading...</span>
            ) : null}
          </div>
          {error ? <p className="text-xs text-destructive">{error.message}</p> : null}
          <div
            className="divide-y divide-border rounded-md border border-border"
            aria-busy={isLoading}
          >
            {articles.slice(0, 20).map((article) => {
              const collection = collections.find((item) => item.id === article.collectionId)
              const previewHref = workspaceSlug
                ? `/help/${workspaceSlug}/articles/${article.slug}`
                : null
              return (
                <div
                  key={article.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      <FileText className="mr-2 inline h-3.5 w-3.5" />
                      {article.title}
                    </p>
                    <p className="truncate type-caption text-subtle-foreground">
                      {collection?.title ?? 'Unknown collection'} · {article.slug}
                    </p>
                  </div>
                  <span className="flex shrink-0 items-center gap-1">
                    <Badge tone={article.status === 'published' ? 'success' : 'neutral'}>
                      {article.status}
                    </Badge>
                    {previewHref && article.status === 'published' ? (
                      <a
                        href={previewHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-subtle-foreground hover:bg-accent hover:text-foreground"
                        aria-label={`Preview ${article.title}`}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : null}
                  </span>
                </div>
              )
            })}
            {articles.length === 0 && !isLoading ? (
              <p className="px-3 py-4 text-center text-xs text-subtle-foreground">
                No articles yet. Write one above or ingest a source.
              </p>
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
