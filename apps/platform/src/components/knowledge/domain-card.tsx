import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Globe2 } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { fetchWorkspaceDetail, updateWorkspace } from '@/lib/api'

export function HelpCenterDomainCard({ workspaceId }: { workspaceId: string | null }) {
  const queryClient = useQueryClient()
  const [domain, setDomain] = useState('')
  const [didHydrate, setDidHydrate] = useState(false)
  const enabled = Boolean(workspaceId)

  const detailQuery = useQuery({
    queryKey: ['workspace-detail', workspaceId],
    queryFn: () => fetchWorkspaceDetail(workspaceId ?? ''),
    enabled
  })

  useEffect(() => {
    const current = detailQuery.data?.workspace.customDomain
    if (didHydrate || current === undefined) return
    setDomain(current ?? '')
    setDidHydrate(true)
  }, [detailQuery.data?.workspace.customDomain, didHydrate])

  const saveMutation = useMutation({
    mutationFn: () =>
      updateWorkspace({
        workspaceId: workspaceId ?? '',
        data: { customDomain: domain.trim() ? domain.trim().toLowerCase() : null }
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspaceId] })
    }
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    saveMutation.mutate()
  }

  const currentDomain = detailQuery.data?.workspace.customDomain ?? null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Help Center Domain</CardTitle>
        <CardDescription>
          Point DNS at the Caddy service, then register the hostname for on-demand TLS.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form className="space-y-2" onSubmit={handleSubmit}>
          <Label htmlFor="help-center-domain">Custom domain</Label>
          <Input
            id="help-center-domain"
            value={domain}
            onChange={(event) => setDomain(event.target.value)}
            placeholder="help.example.com"
          />
          {saveMutation.error ? (
            <p className="text-xs text-destructive">{saveMutation.error.message}</p>
          ) : null}
          {detailQuery.error ? (
            <p className="text-xs text-destructive">{detailQuery.error.message}</p>
          ) : null}
          <div className="flex items-center gap-2">
            <Button
              type="submit"
              disabled={!enabled || saveMutation.isPending || detailQuery.isLoading}
            >
              <Globe2 className="h-3.5 w-3.5" />
              {saveMutation.isPending ? 'Saving...' : 'Save Domain'}
            </Button>
            {currentDomain ? (
              <Badge tone="success">{currentDomain}</Badge>
            ) : (
              <Badge>No domain</Badge>
            )}
          </div>
        </form>
        <p className="type-caption text-subtle-foreground">
          Create a CNAME or A record for this hostname to the host running the optional `tls`
          Compose profile.
        </p>
      </CardContent>
    </Card>
  )
}
