import type { CreateKbSourceInput, KbCollectionDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileUp, GitBranch, Globe, Plug, RefreshCw } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createKbSource, fetchKbSources, syncKbSource, uploadKbDocument } from '@/lib/api'

interface SourcesCardProps {
  workspaceId: string | null
  collections: KbCollectionDto[]
  onArticlesChanged: () => Promise<void>
}

type SourceType = 'github' | 'url_crawler'

export function SourcesCard({ workspaceId, collections, onArticlesChanged }: SourcesCardProps) {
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
      setName('')
      setToken('')
      setWebhookSecret('')
      await invalidateSources()
    }
  })

  const syncMutation = useMutation({
    mutationFn: (sourceId: string) => syncKbSource({ workspaceId: workspaceId ?? '', sourceId }),
    onSuccess: invalidateSources
  })

  const uploadMutation = useMutation({
    mutationFn: () =>
      uploadKbDocument({
        workspaceId: workspaceId ?? '',
        file: pdfFile as File,
        ...(pdfCollectionId ? { collectionId: pdfCollectionId } : {})
      }),
    onSuccess: async () => {
      setPdfFile(null)
      await Promise.all([invalidateSources(), onArticlesChanged()])
    }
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
        <CardTitle>Ingestion Sources</CardTitle>
        <CardDescription>Sync GitHub docs, crawl public pages, or upload PDFs.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="space-y-3" onSubmit={handleCreateSource}>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="kb-source-type">Type</Label>
              <select
                id="kb-source-type"
                value={sourceType}
                onChange={(event) => setSourceType(event.target.value as SourceType)}
                className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
              >
                <option value="github">GitHub Markdown</option>
                <option value="url_crawler">URL Crawler</option>
              </select>
            </div>
            <div>
              <Label htmlFor="kb-source-name">Name</Label>
              <Input
                id="kb-source-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Product Docs"
              />
            </div>
          </div>

          {sourceType === 'github' ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={owner}
                  onChange={(event) => setOwner(event.target.value)}
                  placeholder="GitHub owner"
                  aria-label="GitHub owner"
                />
                <Input
                  value={repo}
                  onChange={(event) => setRepo(event.target.value)}
                  placeholder="Repository"
                  aria-label="GitHub repository"
                />
                <Input
                  value={branch}
                  onChange={(event) => setBranch(event.target.value)}
                  placeholder="Branch"
                  aria-label="GitHub branch"
                />
                <Input
                  value={docsPath}
                  onChange={(event) => setDocsPath(event.target.value)}
                  placeholder="Docs path"
                  aria-label="Docs path"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="password"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder="Token (optional)"
                  aria-label="GitHub token"
                />
                <Input
                  type="password"
                  value={webhookSecret}
                  onChange={(event) => setWebhookSecret(event.target.value)}
                  placeholder="Webhook secret (optional)"
                  aria-label="GitHub webhook secret"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Input
                value={startUrl}
                onChange={(event) => setStartUrl(event.target.value)}
                placeholder="https://docs.example.com"
                aria-label="Crawler start URL"
              />
              <div className="grid grid-cols-3 gap-2">
                <Input
                  value={includePathPrefix}
                  onChange={(event) => setIncludePathPrefix(event.target.value)}
                  placeholder="/docs"
                  aria-label="Included path prefix"
                />
                <Input
                  type="number"
                  min="1"
                  max="250"
                  value={maxPages}
                  onChange={(event) => setMaxPages(event.target.value)}
                  aria-label="Maximum pages"
                />
                <Input
                  type="number"
                  min="0"
                  max="6"
                  value={maxDepth}
                  onChange={(event) => setMaxDepth(event.target.value)}
                  aria-label="Maximum depth"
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
            {createSourceMutation.isPending ? 'Creating...' : 'Create Source'}
          </Button>
        </form>

        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium">Configured sources</p>
            {sourcesQuery.isLoading ? (
              <span className="type-caption text-subtle-foreground">Loading...</span>
            ) : null}
          </div>
          {sources.map((source) => (
            <div
              key={source.id}
              className="space-y-1 rounded-md border border-border px-3 py-2 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-medium">
                  <Plug className="mr-2 inline h-3.5 w-3.5" />
                  {source.name}
                </span>
                <span className="flex items-center gap-1">
                  <Badge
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
                      size="sm"
                      className="h-7 w-7 p-0"
                      disabled={syncMutation.isPending}
                      onClick={() => syncMutation.mutate(source.id)}
                      aria-label={`Sync ${source.name}`}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </Button>
                  ) : null}
                </span>
              </div>
              {source.lastError ? <p className="text-destructive">{source.lastError}</p> : null}
              {source.type === 'github' && workspaceId ? (
                <code className="block truncate font-mono type-micro text-subtle-foreground">
                  {window.location.origin}/api/v1/webhooks/github/{workspaceId}/{source.id}
                </code>
              ) : null}
            </div>
          ))}
          {sources.length === 0 && !sourcesQuery.isLoading ? (
            <p className="text-xs text-subtle-foreground">No external sources configured yet.</p>
          ) : null}
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <Label htmlFor="kb-pdf-upload">PDF ingestion</Label>
          <div className="grid grid-cols-[1fr_150px] gap-2">
            <Input
              id="kb-pdf-upload"
              type="file"
              accept="application/pdf"
              onChange={(event) => setPdfFile(event.target.files?.[0] ?? null)}
            />
            <select
              value={pdfCollectionId}
              onChange={(event) => setPdfCollectionId(event.target.value)}
              className="h-9 rounded-md border border-border bg-background px-2 text-xs"
              aria-label="PDF target collection"
            >
              <option value="">Auto collection</option>
              {collections.map((collection) => (
                <option key={collection.id} value={collection.id}>
                  {collection.title}
                </option>
              ))}
            </select>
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
            {uploadMutation.isPending ? 'Uploading...' : 'Upload PDF'}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
