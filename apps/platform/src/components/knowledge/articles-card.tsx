import { plural } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  type KbArticleSummaryDto,
  type KbCollectionDto,
  type KbPortalDto,
  safeHref
} from '@subiza/shared'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ExternalLink, FileText, Pencil, Send, Trash2, X } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { bulkKbArticles, createKbArticle, fetchKbArticle, updateKbArticle } from '@/lib/api'
import { toast } from '@/stores/toast-store'
import { KbBlockEditor } from './editor/kb-block-editor'

interface ArticlesCardProps {
  workspaceId: string | null
  workspaceSlug: string | null
  collections: KbCollectionDto[]
  portals: KbPortalDto[]
  articles: KbArticleSummaryDto[]
  isLoading: boolean
  error: Error | null
  selectedCollectionId: string
  onChanged: () => Promise<void>
}

type ArticleStatus = 'draft' | 'published' | 'archived'

export function ArticlesCard({
  workspaceId,
  workspaceSlug,
  collections,
  portals,
  articles,
  isLoading,
  error,
  selectedCollectionId,
  onChanged
}: ArticlesCardProps) {
  const { t } = useLingui()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [markdown, setMarkdown] = useState('')
  const [status, setStatus] = useState<ArticleStatus>('published')
  const [locale, setLocale] = useState('en')
  const [portalId, setPortalId] = useState('')
  const [translationGroupId, setTranslationGroupId] = useState('')
  const [noindex, setNoindex] = useState(false)
  const [editorSession, setEditorSession] = useState(0)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const editingQuery = useQuery({
    queryKey: ['kb-article-edit', workspaceId, editingId],
    queryFn: () => fetchKbArticle({ workspaceId: workspaceId ?? '', articleId: editingId ?? '' }),
    enabled: Boolean(workspaceId && editingId)
  })

  useEffect(() => {
    const article = editingQuery.data?.article
    if (!article) return
    setTitle(article.title)
    setMarkdown(article.contentMarkdown)
    setStatus(article.status)
    setLocale(article.locale)
    setPortalId(article.portalId ?? '')
    setTranslationGroupId(article.translationGroupId ?? '')
    setNoindex(article.noindex)
    setEditorSession((s) => s + 1)
  }, [editingQuery.data])

  function resetForm() {
    setEditingId(null)
    setTitle('')
    setMarkdown('')
    setStatus('published')
    setLocale(portals[0]?.defaultLocale ?? 'en')
    setPortalId(portals[0]?.id ?? '')
    setTranslationGroupId('')
    setNoindex(false)
    setEditorSession((s) => s + 1)
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        title: title.trim(),
        contentMarkdown: markdown,
        status,
        locale: locale.trim() || 'en',
        portalId: portalId || null,
        translationGroupId: translationGroupId.trim() || null,
        noindex
      }
      if (editingId) {
        return updateKbArticle({ workspaceId: workspaceId ?? '', articleId: editingId, ...payload })
      }
      return createKbArticle({
        workspaceId: workspaceId ?? '',
        collectionId: selectedCollectionId,
        ...payload
      })
    },
    onSuccess: async () => {
      toast.success(status === 'published' ? t`Article published` : t`Article saved`, title.trim())
      resetForm()
      await onChanged()
    },
    onError: (err) => toast.error(t`Failed to save article`, err.message)
  })

  const bulkMutation = useMutation({
    mutationFn: (action: 'publish' | 'archive' | 'delete') =>
      bulkKbArticles({ workspaceId: workspaceId ?? '', articleIds: [...selectedIds], action }),
    onSuccess: async (result, action) => {
      const heading =
        action === 'publish'
          ? t`Bulk publish complete`
          : action === 'archive'
            ? t`Bulk archive complete`
            : t`Bulk delete complete`
      toast.success(
        heading,
        plural(result.affected, {
          one: '# article affected',
          other: '# articles affected'
        })
      )
      setSelectedIds(new Set())
      await onChanged()
    },
    onError: (err) => toast.error(t`Bulk operation failed`, err.message)
  })

  const deleteSingleMutation = useMutation({
    mutationFn: (articleId: string) =>
      bulkKbArticles({ workspaceId: workspaceId ?? '', articleIds: [articleId], action: 'delete' }),
    onSuccess: async (_res, articleId) => {
      if (editingId === articleId) resetForm()
      toast.success(t`Article deleted`)
      await onChanged()
    },
    onError: (err) => toast.error(t`Failed to delete article`, err.message)
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    saveMutation.mutate()
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const editorReady = !editingId || Boolean(editingQuery.data?.article)
  const canSubmit =
    Boolean(workspaceId) &&
    Boolean(selectedCollectionId || editingId) &&
    title.trim().length > 1 &&
    markdown.trim().length > 0 &&
    !saveMutation.isPending

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Trans comment="Card heading for Knowledge Base articles">Articles</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>
            Block-edited canonical Markdown, rendered and indexed asynchronously for AI retrieval.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <form className="space-y-3" onSubmit={handleSubmit}>
          <div className="grid gap-3 lg:grid-cols-[1fr_150px_130px]">
            <div>
              <Label htmlFor="kb-article-title">
                <Trans comment="Form label for article title">Title</Trans>
              </Label>
              <Input
                id="kb-article-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={t({
                  message: 'Getting started',
                  comment: 'Example article title placeholder'
                })}
              />
            </div>
            <div>
              <Label htmlFor="kb-article-status">
                <Trans comment="Form label for article publication status">Status</Trans>
              </Label>
              <Select
                id="kb-article-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as ArticleStatus)}
              >
                <option value="published">
                  {t({ message: 'Published', comment: 'Article status option for published' })}
                </option>
                <option value="draft">
                  {t({ message: 'Draft', comment: 'Article status option for unpublished draft' })}
                </option>
                <option value="archived">
                  {t({ message: 'Archived', comment: 'Article status option for archived' })}
                </option>
              </Select>
            </div>
            <div>
              <Label htmlFor="kb-article-locale">
                <Trans comment="Form label for article language/locale code">Locale</Trans>
              </Label>
              <Input
                id="kb-article-locale"
                value={locale}
                onChange={(event) => setLocale(event.target.value)}
                placeholder="en"
              />
            </div>
          </div>

          <div className="grid gap-3 lg:grid-cols-[1fr_1fr_auto]">
            <div>
              <Label htmlFor="kb-article-portal">
                <Trans comment="Form label for help center portal selector">Portal</Trans>
              </Label>
              <Select
                id="kb-article-portal"
                value={portalId}
                onChange={(event) => setPortalId(event.target.value)}
              >
                <option value="">
                  {t({
                    message: 'Collection portal',
                    comment: 'Dropdown option to inherit portal from the collection'
                  })}
                </option>
                {portals.map((portal) => (
                  <option key={portal.id} value={portal.id}>
                    {portal.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="kb-translation-group">
                <Trans>Translation group ID</Trans>
              </Label>
              <Input
                id="kb-translation-group"
                value={translationGroupId}
                onChange={(event) => setTranslationGroupId(event.target.value)}
                placeholder={t`Shared across translations`}
              />
            </div>
            <label className="flex items-end gap-2 pb-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={noindex}
                onChange={(event) => setNoindex(event.target.checked)}
                className="h-4 w-4 rounded border-border"
              />
              noindex
            </label>
          </div>

          <div>
            <Label>
              <Trans comment="Form label for article body content editor">Content</Trans>
            </Label>
            {workspaceId && editorReady ? (
              <KbBlockEditor
                key={`${editingId ?? 'new'}:${editorSession}`}
                workspaceId={workspaceId}
                portalId={portalId || null}
                initialMarkdown={markdown}
                onChange={setMarkdown}
              />
            ) : (
              <Skeleton className="h-80 w-full rounded-xl" />
            )}
          </div>

          {saveMutation.error ? (
            <p className="text-xs text-destructive">{saveMutation.error.message}</p>
          ) : null}
          <div className="flex items-center gap-2">
            <Button type="submit" disabled={!canSubmit}>
              <Send className="h-3.5 w-3.5" />
              {saveMutation.isPending ? (
                <Trans comment="Submit button while saving an article">Saving...</Trans>
              ) : editingId ? (
                <Trans>Save changes</Trans>
              ) : status === 'published' ? (
                <Trans>Publish Article</Trans>
              ) : (
                <Trans>Save Draft</Trans>
              )}
            </Button>
            {editingId ? (
              <Button type="button" variant="outline" onClick={resetForm}>
                <X className="h-3.5 w-3.5" /> <Trans>Cancel editing</Trans>
              </Button>
            ) : null}
          </div>
        </form>

        <div className="space-y-2.5 border-t border-border/70 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground">
              <Trans>Latest articles</Trans>
            </p>
            <div className="flex items-center gap-1.5">
              <Badge pill>{articles.length}</Badge>
              {selectedIds.size > 0 ? (
                <>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={bulkMutation.isPending}
                    onClick={() => bulkMutation.mutate('publish')}
                  >
                    <Trans comment="Bulk action button to publish selected articles; count is number selected">
                      Publish {selectedIds.size}
                    </Trans>
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={bulkMutation.isPending}
                    onClick={() => bulkMutation.mutate('archive')}
                  >
                    <Trans comment="Bulk action button to archive selected articles">Archive</Trans>
                  </Button>
                  <Button
                    size="xs"
                    variant="destructive"
                    disabled={bulkMutation.isPending}
                    onClick={() => bulkMutation.mutate('delete')}
                  >
                    <Trans comment="Bulk action button to delete selected articles">Delete</Trans>
                  </Button>
                </>
              ) : null}
            </div>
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
                title={t`No articles yet`}
                description={t`Write an article above or ingest a GitHub / URL / PDF source.`}
                className="py-6"
              />
            ) : (
              <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                {articles.slice(0, 30).map((article) => {
                  const collection = collections.find((item) => item.id === article.collectionId)
                  const previewHref = workspaceSlug
                    ? `/help/${workspaceSlug}/articles/${article.slug}`
                    : null
                  return (
                    <div
                      key={article.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        <input
                          type="checkbox"
                          aria-label={t({
                            message: `Select ${article.title}`,
                            comment: 'Accessible label for checkbox selecting an article row'
                          })}
                          checked={selectedIds.has(article.id)}
                          onChange={() => toggleSelected(article.id)}
                          className="mt-1 h-3.5 w-3.5 rounded border-border"
                        />
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 truncate font-medium text-foreground">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
                            <span className="truncate">{article.title}</span>
                          </p>
                          <p className="mt-0.5 truncate type-caption text-subtle-foreground">
                            {collection?.title ?? t`Unknown collection`} ·{' '}
                            <span className="font-mono">{article.slug}</span> · {article.locale} ·{' '}
                            {t`${article.viewCount ?? 0} views`} ·{' '}
                            {t`${article.helpfulCount ?? 0} helpful`} ·{' '}
                            {t`${article.unhelpfulCount ?? 0} unhelpful`}
                          </p>
                        </div>
                      </div>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <Badge pill tone={article.status === 'published' ? 'success' : 'neutral'}>
                          {article.status}
                        </Badge>
                        <button
                          type="button"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-subtle-foreground hover:bg-accent hover:text-foreground"
                          aria-label={t({
                            message: `Edit ${article.title}`,
                            comment: 'Accessible label for button editing an article'
                          })}
                          onClick={() => setEditingId(article.id)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={deleteSingleMutation.isPending}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-subtle-foreground hover:bg-destructive/10 hover:text-destructive"
                          aria-label={t`Delete ${article.title}`}
                          onClick={() => deleteSingleMutation.mutate(article.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        {safeHref(previewHref) && article.status === 'published' ? (
                          <a
                            href={safeHref(previewHref) ?? undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-subtle-foreground hover:bg-accent hover:text-foreground"
                            aria-label={t({
                              message: `Preview ${article.title}`,
                              comment: 'Accessible label for link opening published article preview'
                            })}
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
