import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type { EmbeddingConfig } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, RefreshCw } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { fetchKbEmbedding, fetchKbReindexJobs, saveKbEmbedding } from '@/lib/api'
import { toast } from '@/stores/toast-store'

type EmbeddingProvider = EmbeddingConfig['provider']

interface EmbeddingCardProps {
  workspaceId: string | null
}

const PROVIDER_LABELS: Record<EmbeddingProvider, string | MessageDescriptor> = {
  gateway: 'Vercel AI Gateway',
  openai: 'OpenAI',
  openai_compatible: msg({
    message: 'OpenAI-compatible',
    comment: 'Embedding provider option for self-hosted OpenAI-compatible APIs'
  }),
  gemini: 'Gemini',
  ollama: 'Ollama'
}

export function EmbeddingCard({ workspaceId }: EmbeddingCardProps) {
  const { t, i18n } = useLingui()
  const queryClient = useQueryClient()
  const [provider, setProvider] = useState<EmbeddingProvider>('openai')
  const [model, setModel] = useState('text-embedding-3-small')
  const [dimensions, setDimensions] = useState<EmbeddingConfig['dimensions']>(1536)
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [didHydrate, setDidHydrate] = useState(false)
  const enabled = Boolean(workspaceId)

  const embeddingQuery = useQuery({
    queryKey: ['kb-embedding', workspaceId],
    queryFn: () => fetchKbEmbedding(workspaceId ?? ''),
    enabled
  })
  const jobsQuery = useQuery({
    queryKey: ['kb-reindex-jobs', workspaceId],
    queryFn: () => fetchKbReindexJobs(workspaceId ?? ''),
    enabled,
    refetchInterval: (query) =>
      query.state.data?.jobs.some((job) => job.status === 'queued' || job.status === 'running')
        ? 3000
        : false
  })

  useEffect(() => {
    const config = embeddingQuery.data?.embedding
    if (!config || didHydrate) return
    setProvider(config.provider)
    setModel(config.model)
    setDimensions(config.dimensions)
    setBaseUrl(config.baseUrl ?? '')
    setDidHydrate(true)
  }, [embeddingQuery.data?.embedding, didHydrate])

  const saveMutation = useMutation({
    mutationFn: (data: EmbeddingConfig) =>
      saveKbEmbedding({ workspaceId: workspaceId ?? '', data }),
    onSuccess: async () => {
      toast.success(t`Embedding config saved`, t`Zero-downtime reindex started`)
      setApiKey('')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['kb-embedding', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['kb-reindex-jobs', workspaceId] })
      ])
    },
    onError: (err) => toast.error(t`Failed to save embedding config`, err.message)
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data: EmbeddingConfig = {
      provider,
      model: model.trim(),
      dimensions,
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {})
    }
    saveMutation.mutate(data)
  }

  const current = embeddingQuery.data?.embedding ?? null
  const isManaged = Boolean(embeddingQuery.data?.managed)
  const requiresKey = provider === 'openai' || provider === 'gemini' || provider === 'gateway'
  const canSubmit =
    enabled &&
    !isManaged &&
    model.trim().length > 0 &&
    (!requiresKey || apiKey.trim().length > 0 || Boolean(current?.hasApiKey)) &&
    !saveMutation.isPending

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Trans comment="Card heading for vector embedding configuration">Embeddings</Trans>
        </CardTitle>
        <CardDescription>
          {isManaged ? (
            <Trans>
              Managed by Subiza Cloud via Vercel AI Gateway. Vector indexing runs automatically.
            </Trans>
          ) : (
            <Trans>
              Workspace-owned BYOK embedding configuration. Saving a model change starts a
              zero-downtime reindex.
            </Trans>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {isManaged ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-background/60 px-4 py-3 text-xs">
            <div>
              <p className="font-medium text-foreground">
                <Trans>Managed Embedding Model</Trans>
              </p>
              <p className="mt-0.5 font-mono text-muted-foreground">
                {current
                  ? `${current.provider}:${current.model} (${current.dimensions}d)`
                  : t`Configured by platform`}
              </p>
            </div>
            <Badge dot pill tone="success">
              Subiza Cloud
            </Badge>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={handleSubmit}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="kb-embedding-provider">
                  <Trans comment="Form label for AI embedding provider">Provider</Trans>
                </Label>
                <Select
                  id="kb-embedding-provider"
                  value={provider}
                  onChange={(event) => setProvider(event.target.value as EmbeddingProvider)}
                >
                  {Object.entries(PROVIDER_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {typeof label === 'string' ? label : i18n._(label)}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="kb-embedding-model">
                  <Trans comment="Form label for AI embedding model name">Model</Trans>
                </Label>
                <Input
                  id="kb-embedding-model"
                  value={model}
                  onChange={(event) => setModel(event.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="kb-embedding-dimensions">
                  <Trans comment="Form label for embedding vector dimensions">Dimensions</Trans>
                </Label>
                <Select
                  id="kb-embedding-dimensions"
                  value={dimensions}
                  onChange={(event) =>
                    setDimensions(Number(event.target.value) as EmbeddingConfig['dimensions'])
                  }
                >
                  {[768, 1024, 1536, 3072].map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="kb-embedding-key">
                  <Trans>API key</Trans>
                </Label>
                <Input
                  id="kb-embedding-key"
                  type="password"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder={
                    current?.hasApiKey ? t`Leave blank to keep existing key` : t`Provider API key`
                  }
                />
              </div>
            </div>
            <div>
              <Label htmlFor="kb-embedding-base-url">
                <Trans>Base URL</Trans>
              </Label>
              <Input
                id="kb-embedding-base-url"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                placeholder={
                  provider === 'ollama' ? 'http://localhost:11434' : 'https://api.openai.com/v1'
                }
              />
            </div>
            {saveMutation.error ? (
              <p className="text-xs text-destructive">{saveMutation.error.message}</p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2.5">
              <Button type="submit" disabled={!canSubmit}>
                <KeyRound className="h-3.5 w-3.5" />
                {saveMutation.isPending ? (
                  <Trans comment="Submit button while saving embedding configuration">
                    Saving...
                  </Trans>
                ) : (
                  <Trans>Save & Reindex</Trans>
                )}
              </Button>
              {current ? (
                <Badge dot pill tone="success">
                  {current.provider}:{current.model}
                </Badge>
              ) : (
                <Badge pill>
                  <Trans>No embedding model</Trans>
                </Badge>
              )}
            </div>
          </form>
        )}

        <div className="space-y-2.5 border-t border-border/70 pt-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <RefreshCw className="h-3.5 w-3.5 text-primary-text" /> <Trans>Reindex jobs</Trans>
          </div>
          {(jobsQuery.data?.jobs ?? []).slice(0, 4).map((job) => {
            const progress =
              job.totalChunks > 0 ? Math.round((job.processedChunks / job.totalChunks) * 100) : 0
            return (
              <div
                key={job.id}
                className="rounded-xl border border-border/80 bg-background/60 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-foreground/90">{job.targetModelId}</span>
                  <Badge
                    pill
                    tone={
                      job.status === 'failed'
                        ? 'destructive'
                        : job.status === 'completed'
                          ? 'success'
                          : 'warning'
                    }
                  >
                    {job.status}
                  </Badge>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <p className="mt-1.5 font-mono type-micro text-subtle-foreground">
                  <Trans comment="Embedding reindex job progress showing processed chunks">
                    {job.processedChunks}/{job.totalChunks} chunks ({progress}%)
                  </Trans>
                </p>
              </div>
            )
          })}
          {(jobsQuery.data?.jobs.length ?? 0) === 0 ? (
            <p className="text-xs text-subtle-foreground">
              <Trans>No reindex jobs yet.</Trans>
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
