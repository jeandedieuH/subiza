import { Trans, useLingui } from '@lingui/react/macro'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BookOpen,
  CheckCircle2,
  FileText,
  FolderKanban,
  Globe2,
  Lightbulb,
  Plug,
  Search
} from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { PageContent, PageHeader, PageShell, StatCard } from '@/components/ui/page-shell'
import { PlanGateCard } from '@/components/ui/plan-gate-card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { fetchKbArticles, fetchKbCollections, fetchKbPortals } from '@/lib/api'
import { useWorkspaceEntitlements } from '@/lib/use-entitlements'
import { ArticlesCard } from './articles-card'
import { CollectionsCard } from './collections-card'
import { HelpCenterDomainCard } from './domain-card'
import { EmbeddingCard } from './embedding-card'
import { KbSuggestionsCard } from './kb-suggestions-card'
import { PortalsCard } from './portals-card'
import { KnowledgeSearchCard } from './search-card'
import { SourcesCard } from './sources-card'

interface KnowledgePanelProps {
  workspaceId: string | null
  workspaceSlug: string | null
}

export function KnowledgePanel({ workspaceId, workspaceSlug }: KnowledgePanelProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const { entitlements, hasFeature, isCloud } = useWorkspaceEntitlements(workspaceId)
  const canHelpCenter = hasFeature('helpCenter')
  const [selectedCollectionId, setSelectedCollectionId] = useState('')
  const enabled = Boolean(workspaceId && canHelpCenter)

  const collectionsQuery = useQuery({
    queryKey: ['kb-collections', workspaceId],
    queryFn: () => fetchKbCollections(workspaceId ?? ''),
    enabled
  })
  const portalsQuery = useQuery({
    queryKey: ['kb-portals', workspaceId],
    queryFn: () => fetchKbPortals(workspaceId ?? ''),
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
  const publishedCount = articles.filter((a) => a.status === 'published').length
  const draftCount = articles.filter((a) => a.status === 'draft').length

  async function invalidateKnowledge() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['kb-collections', workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ['kb-articles', workspaceId] }),
      queryClient.invalidateQueries({ queryKey: ['kb-portals', workspaceId] })
    ])
  }

  if (entitlements && isCloud && !canHelpCenter) {
    return (
      <PageShell>
        <PageHeader
          title={t`Knowledge Base`}
          description={t`Upgrade to Starter or higher to publish a Help Center and train AI retrieval.`}
        />
        <PageContent maxWidth="xl">
          <PlanGateCard
            title={t`Knowledge Base requires Starter or higher`}
            description={t`Create public help-center collections, ingest external docs, and power hybrid RAG answers on Starter, Growth, Scale, or Enterprise.`}
            requiredPlan={t`Starter+`}
          />
        </PageContent>
      </PageShell>
    )
  }

  return (
    <PageShell>
      <PageHeader
        title={t`Knowledge Base`}
        description={t`Organize public help-center collections, ingest external docs, and tune hybrid RAG retrieval.`}
        badge={
          <Badge dot pill tone="accent">
            <Trans>Hybrid RAG Active</Trans>
          </Badge>
        }
      />

      <PageContent maxWidth="xl">
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard
            label={t({
              message: 'Collections',
              comment: 'Stat card label for count of KB collections'
            })}
            value={String(collections.length)}
            detail={t`Public & internal sections`}
            icon={<FolderKanban className="h-4 w-4 text-primary-text" />}
            accent
          />
          <StatCard
            label={t`Published Articles`}
            value={String(publishedCount)}
            detail={t`Indexed for AI & Help Center`}
            icon={<CheckCircle2 className="h-4 w-4 text-success" />}
          />
          <StatCard
            label={t({
              message: 'Drafts',
              comment: 'Stat card label for count of draft KB articles'
            })}
            value={String(draftCount)}
            detail={t`Pending review & publish`}
            icon={<FileText className="h-4 w-4" />}
          />
        </div>

        <Tabs defaultValue="content">
          <TabsList>
            <TabsTrigger value="content" icon={<BookOpen className="h-3.5 w-3.5" />}>
              <Trans>Articles &amp; Collections</Trans>
            </TabsTrigger>
            <TabsTrigger value="sources" icon={<Plug className="h-3.5 w-3.5" />}>
              <Trans>Ingestion Sources</Trans>
            </TabsTrigger>
            <TabsTrigger value="search" icon={<Search className="h-3.5 w-3.5" />}>
              <Trans>Search Playground</Trans>
            </TabsTrigger>
            <TabsTrigger value="gaps" icon={<Lightbulb className="h-3.5 w-3.5" />}>
              <Trans>Content Gaps</Trans>
            </TabsTrigger>
            <TabsTrigger value="settings" icon={<Globe2 className="h-3.5 w-3.5" />}>
              <Trans>Embeddings &amp; Domain</Trans>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="content">
            <div className="grid gap-5 xl:grid-cols-[340px_1fr]">
              <CollectionsCard
                workspaceId={workspaceId}
                collections={collections}
                isLoading={collectionsQuery.isLoading}
                error={collectionsQuery.error}
                selectedCollectionId={selectedCollection}
                onSelectCollection={setSelectedCollectionId}
                onChanged={invalidateKnowledge}
              />
              <ArticlesCard
                workspaceId={workspaceId}
                workspaceSlug={workspaceSlug}
                collections={collections}
                portals={portalsQuery.data?.portals ?? []}
                articles={articles}
                isLoading={articlesQuery.isLoading}
                error={articlesQuery.error}
                selectedCollectionId={selectedCollection}
                onChanged={invalidateKnowledge}
              />
            </div>
          </TabsContent>

          <TabsContent value="sources">
            <div className="max-w-3xl">
              <SourcesCard
                workspaceId={workspaceId}
                collections={collections}
                onArticlesChanged={invalidateKnowledge}
              />
            </div>
          </TabsContent>

          <TabsContent value="search">
            <div className="max-w-3xl">
              <KnowledgeSearchCard workspaceId={workspaceId} />
            </div>
          </TabsContent>

          <TabsContent value="gaps">
            <KbSuggestionsCard
              workspaceId={workspaceId}
              collections={collections}
              onPublished={invalidateKnowledge}
            />
          </TabsContent>

          <TabsContent value="settings">
            <div className="grid gap-5 lg:grid-cols-2">
              <EmbeddingCard workspaceId={workspaceId} />
              <PortalsCard
                workspaceId={workspaceId}
                portals={portalsQuery.data?.portals ?? []}
                onChanged={invalidateKnowledge}
              />
              <HelpCenterDomainCard workspaceId={workspaceId} />
            </div>
          </TabsContent>
        </Tabs>
      </PageContent>
    </PageShell>
  )
}
