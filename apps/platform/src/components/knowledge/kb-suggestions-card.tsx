import type { KbCollectionDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Lightbulb, Sparkles, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Select } from '@/components/ui/select'
import {
  approveAiKbSuggestionApi,
  dismissAiKbSuggestionApi,
  fetchAiKbSuggestions,
  mineAiKbSuggestions
} from '@/lib/api'
import { toast } from '@/stores/toast-store'

export function KbSuggestionsCard({
  workspaceId,
  collections,
  onPublished
}: {
  workspaceId: string | null
  collections: KbCollectionDto[]
  onPublished: () => Promise<void>
}) {
  const queryClient = useQueryClient()
  const [collectionId, setCollectionId] = useState(collections[0]?.id ?? '')

  const suggestionsQuery = useQuery({
    queryKey: ['ai-kb-suggestions', workspaceId],
    queryFn: () => fetchAiKbSuggestions(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const mineMutation = useMutation({
    mutationFn: () => mineAiKbSuggestions(workspaceId ?? ''),
    onSuccess: async (res) => {
      toast.success(`Scanned ${res.scanned} resolved threads, created ${res.created} suggestions`)
      await queryClient.invalidateQueries({ queryKey: ['ai-kb-suggestions', workspaceId] })
    },
    onError: (err) => toast.error('Mining failed', err.message)
  })

  const approveMutation = useMutation({
    mutationFn: (suggestionId: string) => {
      const targetCollection = collectionId || collections[0]?.id
      if (!targetCollection) throw new Error('Create a collection first')
      return approveAiKbSuggestionApi({
        workspaceId: workspaceId ?? '',
        suggestionId,
        data: { collectionId: targetCollection, publish: true }
      })
    },
    onSuccess: async () => {
      toast.success('Suggestion published to Knowledge Base')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['ai-kb-suggestions', workspaceId] }),
        onPublished()
      ])
    },
    onError: (err) => toast.error('Could not publish suggestion', err.message)
  })

  const dismissMutation = useMutation({
    mutationFn: (suggestionId: string) =>
      dismissAiKbSuggestionApi({ workspaceId: workspaceId ?? '', suggestionId }),
    onSuccess: async () => {
      toast.success('Suggestion dismissed')
      await queryClient.invalidateQueries({ queryKey: ['ai-kb-suggestions', workspaceId] })
    },
    onError: (err) => toast.error('Dismiss failed', err.message)
  })

  const suggestions = suggestionsQuery.data?.suggestions ?? []

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>AI Content Gap Suggestions</CardTitle>
            <CardDescription>
              Frequently resolved customer questions without existing Help Center coverage.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {collections.length > 0 ? (
              <Select
                size="sm"
                value={collectionId || collections[0]?.id || ''}
                onChange={(e) => setCollectionId(e.target.value)}
                aria-label="Target collection for publishing"
                className="min-w-36"
              >
                {collections.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.title}
                  </option>
                ))}
              </Select>
            ) : null}
            <Button
              type="button"
              size="xs"
              variant="secondary"
              disabled={!workspaceId || mineMutation.isPending}
              onClick={() => mineMutation.mutate()}
            >
              <Sparkles className="h-3 w-3" />
              {mineMutation.isPending ? 'Scanning...' : 'Mine Gaps Now'}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {suggestions.length === 0 ? (
          <EmptyState
            icon={<Lightbulb className="h-4 w-4" />}
            title="No content gaps detected yet"
            description="Enable FAQ Gap Mining on an assistant or click Mine Gaps Now to scan resolved threads."
          />
        ) : (
          suggestions.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-border/80 bg-background/70 p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-foreground">{item.question}</p>
                  <Badge
                    pill
                    tone={
                      item.status === 'approved'
                        ? 'success'
                        : item.status === 'dismissed'
                          ? 'neutral'
                          : 'info'
                    }
                  >
                    {item.status}
                  </Badge>
                </div>
                {item.status === 'pending' ? (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      disabled={approveMutation.isPending || collections.length === 0}
                      onClick={() => approveMutation.mutate(item.id)}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      Approve &amp; Publish
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={dismissMutation.isPending}
                      onClick={() => dismissMutation.mutate(item.id)}
                    >
                      <XCircle className="h-3 w-3" />
                      Dismiss
                    </Button>
                  </div>
                ) : null}
              </div>
              <p className="whitespace-pre-wrap text-xs text-muted-foreground">
                {item.proposedAnswerMarkdown}
              </p>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}
