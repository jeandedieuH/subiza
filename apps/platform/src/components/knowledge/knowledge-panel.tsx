import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { fetchKbArticles, fetchKbCollections } from '@/lib/api'
import { ArticlesCard } from './articles-card'
import { CollectionsCard } from './collections-card'
import { HelpCenterDomainCard } from './domain-card'
import { EmbeddingCard } from './embedding-card'
import { KnowledgeSearchCard } from './search-card'
import { SourcesCard } from './sources-card'

interface KnowledgePanelProps {
  workspaceId: string | null
  workspaceSlug: string | null
}

export function KnowledgePanel({ workspaceId, workspaceSlug }: KnowledgePanelProps) {
  const queryClient = useQueryClient()
  const [selectedCollectionId, setSelectedCollectionId] = useState('')
  const enabled = Boolean(workspaceId)

  const collectionsQuery = useQuery({
    queryKey: ['kb-collections', workspaceId],
    queryFn: () => fetchKbCollections(workspaceId ?? ''),
    enabled
  })
  const articlesQuery = useQuery({
    queryKey: ['kb-articles', workspaceId],
    queryFn: () => fetchKbArticles(workspaceId ?? ''),
    enabled
  })

  const collections = collectionsQuery.data?.collections ?? []
  const articles = articlesQuery.data?.articles ?? []
  const selectedCollection = selectedCollectionId || collections[0]?.id || ''

  async function invalidateKnowledge() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['kb-collections', workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ['kb-articles', workspaceId] })
    ])
  }

  return (
    <main className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-7xl space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Knowledge Base</h2>
            <p className="text-xs text-muted-foreground">
              Collections, Markdown articles, ingestion sources, BYOK embeddings, and hybrid
              retrieval.
            </p>
          </div>
          <Badge tone="accent">M3 Hybrid RAG</Badge>
        </div>

        <div className="grid gap-4 xl:grid-cols-[360px_1fr]">
          <div className="space-y-4">
            <CollectionsCard
              workspaceId={workspaceId}
              collections={collections}
              isLoading={collectionsQuery.isLoading}
              error={collectionsQuery.error}
              selectedCollectionId={selectedCollection}
              onSelectCollection={setSelectedCollectionId}
              onChanged={invalidateKnowledge}
            />
            <SourcesCard
              workspaceId={workspaceId}
              collections={collections}
              onArticlesChanged={invalidateKnowledge}
            />
            <HelpCenterDomainCard workspaceId={workspaceId} />
          </div>

          <div className="space-y-4">
            <KnowledgeSearchCard workspaceId={workspaceId} />
            <EmbeddingCard workspaceId={workspaceId} />
            <ArticlesCard
              workspaceId={workspaceId}
              workspaceSlug={workspaceSlug}
              collections={collections}
              articles={articles}
              isLoading={articlesQuery.isLoading}
              error={articlesQuery.error}
              selectedCollectionId={selectedCollection}
              onChanged={invalidateKnowledge}
            />
          </div>
        </div>
      </div>
    </main>
  )
}
