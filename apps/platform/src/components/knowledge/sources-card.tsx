import { Trans, useLingui } from '@lingui/react/macro'
import type { CreateKbSourceInput, KbCollectionDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileUp, GitBranch, Globe, Plug, RefreshCw } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { createKbSource, fetchKbSources, syncKbSource, uploadKbDocument } from '@/lib/api'
import { toast } from '@/stores/toast-store'

interface SourcesCardProps {
  workspaceId: string | null
  collections: KbCollectionDto[]
  onArticlesChanged: () => Promise<void>
}

type SourceType = 'github' | 'url_crawler'

export function SourcesCard({ workspaceId, collections, onArticlesChanged }: SourcesCardProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [sourceType, setSourceType] = useState<SourceType>('github')
  const [name, setName] = useState('')
  const [owner, setOwner] = useState('')
  const [repo, setRepo] = useState('')
  const [branch, setBranch] = useState('main')
  const [docsPath, setDocsPath] = useState('docs')
  const [token, setToken] = useState('')
  const [webhookSecret, setWebhookSecret] = useState('')
  const [startUrl, setStartUrl] = useState('')
  const [includePathPrefix, setIncludePathPrefix] = useState('')
  const [maxPages, setMaxPages] = useState('50')
  const [maxDepth, setMaxDepth] = useState('2')
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [pdfCollectionId, setPdfCollectionId] = useState('')
  const enabled = Boolean(workspaceId)

  const sourcesQuery = useQuery({
    queryKey: ['kb-sources', workspaceId],
    queryFn: () => fetchKbSources(workspaceId ?? ''),
    enabled
  })

  async function invalidateSources() {
    await queryClient.invalidateQueries({ queryKey: ['kb-sources', workspaceId] })
  }

  const createSourceMutation = useMutation({
    mutationFn: (data: CreateKbSourceInput) =>
      createKbSource({ workspaceId: workspaceId ?? '', data }),
    onSuccess: async () => {
      toast.success(t`Ingestion source added`, name.trim())
      setName('')
      setToken('')
      setWebhookSecret('')
      await invalidateSources()
    },
    onError: (err) => toast.error(t`Source creation failed`, err.message)
  })

  const syncMutation = useMutation({
    mutationFn: (sourceId: string) => syncKbSource({ workspaceId: workspaceId ?? '', sourceId }),
    onSuccess: async () => {
      toast.success(t`Source sync triggered`)
      await invalidateSources()
    },
    onError: (err) => toast.error(t`Sync failed`, err.message)
  })

  const uploadMutation = useMutation({
    mutationFn: () =>
      uploadKbDocument({
        workspaceId: workspaceId ?? '',
        file: pdfFile as File,
        ...(pdfCollectionId ? { collectionId: pdfCollectionId } : {})
      }),
    onSuccess: async () => {
      toast.success(t`PDF uploaded for ingestion`)
      setPdfFile(null)
      await Promise.all([invalidateSources(), onArticlesChanged()])
    },
    onError: (err) => toast.error(t`PDF upload failed`, err.message)
  })

  function buildSourceInput(): CreateKbSourceInput | null {
    if (!name.trim()) return null
    if (sourceType === 'github') {
      if (!owner.trim() || !repo.trim()) return null
      return {
        name: name.trim(),
        config: {
          type: 'github',
          owner: owner.trim(),
          repo: repo.trim(),
          branch: branch.trim() || 'main',
          docsPath: docsPath.trim(),
          ...(token.trim() ? { token: token.trim() } : {}),
          ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {})
        }
      }
    }
    if (!startUrl.trim()) return null
    return {
      name: name.trim(),
      config: {
        type: 'url_crawler',
        startUrl: startUrl.trim(),
        maxPages: Number(maxPages) || 50,
        maxDepth: Number(maxDepth) || 2,
        ...(includePathPrefix.trim() ? { includePathPrefix: includePathPrefix.trim() } : {})
      }
    }
  }

  function handleCreateSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = buildSourceInput()
    if (input) createSourceMutation.mutate(input)
  }

  const sources = sourcesQuery.data?.sources ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Trans>Ingestion Sources</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>
            Sync GitHub Markdown repositories, crawl public documentation URLs, or upload PDFs.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <form className="space-y-3" onSubmit={handleCreateSource}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="kb-source-type">
                <Trans>Source Type</Trans>
              </Label>
              <Select
                id="kb-source-type"
                value={sourceType}
                onChange={(event) => setSourceType(event.target.value as SourceType)}
              >
                <option value="github">{t`GitHub Markdown`}</option>
                <option value="url_crawler">{t`URL Crawler`}</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="kb-source-name">
                <Trans comment="Form label for ingestion source name">Name</Trans>
              </Label>
              <Input
                id="kb-source-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t({
                  message: 'Product Docs',
                  comment: 'Example ingestion source name placeholder'
                })}
              />
            </div>
          </div>

          {sourceType === 'github' ? (
            <div className="space-y-2.5">
              <div className="grid gap-2.5 sm:grid-cols-2">
                <Input
                  value={owner}
                  onChange={(event) => setOwner(event.target.value)}
                  placeholder={t`GitHub owner`}
                  aria-label={t`GitHub owner`}
                />
                <Input
                  value={repo}
                  onChange={(event) => setRepo(event.target.value)}
                  placeholder={t({
                    message: 'Repository',
                    comment: 'Placeholder for GitHub repository name'
                  })}
                  aria-label={t`GitHub repository`}
                />
                <Input
                  value={branch}
                  onChange={(event) => setBranch(event.target.value)}
                  placeholder={t({
                    message: 'Branch',
                    comment: 'Placeholder for Git branch name'
                  })}
                  aria-label={t`GitHub branch`}
                />
                <Input
                  value={docsPath}
                  onChange={(event) => setDocsPath(event.target.value)}
                  placeholder={t`Docs path`}
                  aria-label={t`Docs path`}
                />
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <Input
                  type="password"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder={t`Token (optional)`}
                  aria-label={t`GitHub token`}
                />
                <Input
                  type="password"
                  value={webhookSecret}
                  onChange={(event) => setWebhookSecret(event.target.value)}
                  placeholder={t`Webhook secret (optional)`}
                  aria-label={t`GitHub webhook secret`}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <Input
                value={startUrl}
                onChange={(event) => setStartUrl(event.target.value)}
                placeholder="https://docs.example.com"
                aria-label={t`Crawler start URL`}
              />
              <div className="grid grid-cols-3 gap-2.5">
                <Input
                  value={includePathPrefix}
                  onChange={(event) => setIncludePathPrefix(event.target.value)}
                  placeholder="/docs"
                  aria-label={t`Included path prefix`}
                />
                <Input
                  type="number"
                  min="1"
                  max="250"
                  value={maxPages}
                  onChange={(event) => setMaxPages(event.target.value)}
                  aria-label={t`Maximum pages`}
                />
                <Input
                  type="number"
                  min="0"
                  max="6"
                  value={maxDepth}
                  onChange={(event) => setMaxDepth(event.target.value)}
                  aria-label={t`Maximum depth`}
                />
              </div>
            </div>
          )}

          {createSourceMutation.error ? (
            <p className="text-xs text-destructive">{createSourceMutation.error.message}</p>
          ) : null}
          <Button
            type="submit"
            disabled={!enabled || !buildSourceInput() || createSourceMutation.isPending}
          >
            {sourceType === 'github' ? (
              <GitBranch className="h-3.5 w-3.5" />
            ) : (
              <Globe className="h-3.5 w-3.5" />
            )}
            {createSourceMutation.isPending ? (
              <Trans comment="Submit button while creating an ingestion source">Creating...</Trans>
            ) : (
              <Trans>Create Source</Trans>
            )}
          </Button>
        </form>

        <div className="space-y-2.5 border-t border-border/70 pt-4">
          <p className="text-xs font-semibold text-foreground">
            <Trans>Configured sources</Trans>
          </p>
          {sourcesQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-14 w-full rounded-lg" />
              <Skeleton className="h-14 w-full rounded-lg" />
            </div>
          ) : sources.length === 0 ? (
            <EmptyState
              icon={<Plug className="h-4 w-4" />}
              title={t`No external sources configured`}
              description={t`Connect a GitHub repository or URL crawler above to ingest documentation.`}
              className="py-6"
            />
          ) : (
            sources.map((source) => (
              <div
                key={source.id}
                className="space-y-1.5 rounded-xl border border-border/80 bg-background/60 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 truncate font-medium text-foreground">
                    <Plug className="h-3.5 w-3.5 shrink-0 text-primary-text" />
                    <span className="truncate">{source.name}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Badge
                      dot
                      pill
                      tone={
                        source.syncStatus === 'error'
                          ? 'destructive'
                          : source.syncStatus === 'ready'
                            ? 'success'
                            : 'neutral'
                      }
                    >
                      {source.syncStatus}
                    </Badge>
                    {source.type === 'github' || source.type === 'url_crawler' ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        disabled={syncMutation.isPending}
                        onClick={() => syncMutation.mutate(source.id)}
                        aria-label={t({
                          message: `Sync ${source.name}`,
                          comment: 'Accessible label for button triggering source sync'
                        })}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </Button>
                    ) : null}
                  </span>
                </div>
                {source.lastError ? <p className="text-destructive">{source.lastError}</p> : null}
                {source.type === 'github' && workspaceId ? (
                  <code className="block truncate rounded bg-muted px-2 py-1 font-mono type-micro text-subtle-foreground">
                    {window.location.origin}/api/v1/webhooks/github/{workspaceId}/{source.id}
                  </code>
                ) : null}
              </div>
            ))
          )}
        </div>

        <div className="space-y-2.5 border-t border-border/70 pt-4">
          <Label htmlFor="kb-pdf-upload">
            <Trans>PDF document ingestion</Trans>
          </Label>
          <div className="grid gap-2.5 sm:grid-cols-[1fr_180px]">
            <Input
              id="kb-pdf-upload"
              type="file"
              accept="application/pdf"
              onChange={(event) => setPdfFile(event.target.files?.[0] ?? null)}
            />
            <Select
              value={pdfCollectionId}
              onChange={(event) => setPdfCollectionId(event.target.value)}
              aria-label={t`PDF target collection`}
            >
              <option value="">
                {t({
                  message: 'Auto collection',
                  comment:
                    'Dropdown option to automatically select target collection for PDF upload'
                })}
              </option>
              {collections.map((collection) => (
                <option key={collection.id} value={collection.id}>
                  {collection.title}
                </option>
              ))}
            </Select>
          </div>
          {uploadMutation.error ? (
            <p className="text-xs text-destructive">{uploadMutation.error.message}</p>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            disabled={!enabled || !pdfFile || uploadMutation.isPending}
            onClick={() => uploadMutation.mutate()}
          >
            <FileUp className="h-3.5 w-3.5" />
            {uploadMutation.isPending ? (
              <Trans comment="Button while uploading a PDF document">Uploading...</Trans>
            ) : (
              <Trans>Upload PDF</Trans>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
