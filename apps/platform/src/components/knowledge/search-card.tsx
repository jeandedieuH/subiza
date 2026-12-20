import { Trans, useLingui } from '@lingui/react/macro'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { searchKb } from '@/lib/api'

export function KnowledgeSearchCard({ workspaceId }: { workspaceId: string | null }) {
  const { t } = useLingui()
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedQuery(query.trim()), 350)
    return () => clearTimeout(timeout)
  }, [query])

  const searchQuery = useQuery({
    queryKey: ['kb-search', workspaceId, debouncedQuery],
    queryFn: () => searchKb({ workspaceId: workspaceId ?? '', query: debouncedQuery }),
    enabled: Boolean(workspaceId) && debouncedQuery.length > 1
  })

  const results = searchQuery.data?.results ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Trans>Hybrid Search Playground</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>Test semantic pgvector retrieval fused with Postgres full-text search.</Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t`Search knowledge chunks...`}
              aria-label={t`Search knowledge base`}
              className="pl-8"
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            aria-label={t({
              message: 'Search',
              comment: 'Accessible label for knowledge search button'
            })}
            disabled={searchQuery.isFetching}
          >
            <Search className="h-3.5 w-3.5" />
          </Button>
        </div>

        {searchQuery.error ? (
          <p className="text-xs text-destructive">{searchQuery.error.message}</p>
        ) : null}

        <div className="space-y-2.5" aria-busy={searchQuery.isFetching}>
          {searchQuery.isFetching ? (
            <div className="space-y-2">
              <Skeleton className="h-20 w-full rounded-xl" />
              <Skeleton className="h-20 w-full rounded-xl" />
            </div>
          ) : results.length > 0 ? (
            results.map((result) => (
              <div
                key={result.chunkId}
                className="rounded-xl border border-border/80 bg-background/60 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-foreground">{result.articleTitle}</p>
                  <div className="flex gap-1.5">
                    {result.semanticRank ? (
                      <Badge tone="accent">
                        <Trans comment="Badge showing vector semantic search rank position">
                          semantic #{result.semanticRank}
                        </Trans>
                      </Badge>
                    ) : null}
                    {result.lexicalRank ? (
                      <Badge>
                        <Trans comment="Badge showing full-text lexical search rank position">
                          lexical #{result.lexicalRank}
                        </Trans>
                      </Badge>
                    ) : null}
                  </div>
                </div>
                {result.headingPath ? (
                  <p className="mt-1 font-mono type-micro text-subtle-foreground">
                    {result.headingPath}
                  </p>
                ) : null}
                <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                  {result.excerpt}
                </p>
              </div>
            ))
          ) : debouncedQuery.length > 1 ? (
            <EmptyState
              icon={<Search className="h-4 w-4" />}
              title={t`No matching chunks`}
              description={t`Publish articles and configure an embedding model for semantic matches.`}
              className="py-6"
            />
          ) : (
            <p className="text-xs text-subtle-foreground">
              <Trans>Type at least two characters to inspect ranked retrieval results.</Trans>
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
