import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { searchKb } from '@/lib/api'

export function KnowledgeSearchCard({ workspaceId }: { workspaceId: string | null }) {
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
        <CardTitle>Hybrid Search</CardTitle>
        <CardDescription>
          Semantic pgvector retrieval fused with Postgres full-text search.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search knowledge..."
            aria-label="Search knowledge base"
          />
          <Button
            type="button"
            variant="secondary"
            aria-label="Search"
            disabled={searchQuery.isFetching}
          >
            <Search className="h-3.5 w-3.5" />
          </Button>
        </div>
        {searchQuery.error ? (
          <p className="text-xs text-destructive">{searchQuery.error.message}</p>
        ) : null}
        <div className="space-y-2" aria-busy={searchQuery.isFetching}>
          {results.map((result) => (
            <div key={result.chunkId} className="rounded-md border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold">{result.articleTitle}</p>
                <div className="flex gap-1">
                  {result.semanticRank ? (
                    <Badge tone="accent">semantic #{result.semanticRank}</Badge>
                  ) : null}
                  {result.lexicalRank ? <Badge>lexical #{result.lexicalRank}</Badge> : null}
                </div>
              </div>
              {result.headingPath ? (
                <p className="mt-1 type-caption text-subtle-foreground">{result.headingPath}</p>
              ) : null}
              <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{result.excerpt}</p>
            </div>
          ))}
          {debouncedQuery.length > 1 && !searchQuery.isFetching && results.length === 0 ? (
            <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-subtle-foreground">
              No matching chunks. Publish content and configure embeddings for semantic matches.
            </p>
          ) : null}
          {debouncedQuery.length <= 1 ? (
            <p className="text-xs text-subtle-foreground">
              Type at least two characters to search.
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
