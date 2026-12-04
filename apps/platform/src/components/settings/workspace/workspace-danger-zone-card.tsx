import type { WorkspaceDetail } from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { AlertTriangle, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { deleteWorkspace } from '@/lib/api'
import { toast } from '@/stores/toast-store'
import { useUiStore } from '@/stores/ui-store'

export interface WorkspaceDangerZoneCardProps {
  workspace: WorkspaceDetail
}

export function WorkspaceDangerZoneCard({ workspace }: WorkspaceDangerZoneCardProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const setActiveWorkspaceId = useUiStore((state) => state.setActiveWorkspaceId)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [typedSlug, setTypedSlug] = useState('')

  const deleteMutation = useMutation({
    mutationFn: () => deleteWorkspace(workspace.id),
    onSuccess: async () => {
      setConfirmOpen(false)
      setActiveWorkspaceId(null)
      toast.success('Workspace deleted', workspace.name)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workspaces'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace-creation-eligibility'] })
      ])
      void navigate({
        to: '/inbox/$view/{-$conversationId}',
        params: { view: 'my_inbox', conversationId: undefined }
      })
    },
    onError: (err) => toast.error('Could not delete workspace', err.message)
  })

  const canDelete = typedSlug.trim() === workspace.slug && !deleteMutation.isPending

  return (
    <Card className="border-destructive/35">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-destructive">
          <AlertTriangle className="h-4 w-4" />
          Danger Zone
        </CardTitle>
        <CardDescription>
          Permanently delete this workspace and all conversations, contacts, knowledge articles, API
          keys, and integrations inside it.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-muted-foreground">
          This action is irreversible. Only workspace owners can delete a workspace.
        </div>
        <Button
          type="button"
          variant="destructive"
          size="md"
          onClick={() => {
            setTypedSlug('')
            setConfirmOpen(true)
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
          Delete Workspace
        </Button>

        <Dialog
          open={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          title={`Delete "${workspace.name}"?`}
          description="All workspace data will be permanently erased and cannot be recovered."
          maxWidth="sm"
        >
          <div className="space-y-4">
            <div>
              <Label htmlFor="confirm-delete-slug">
                Type <code className="font-mono text-foreground">{workspace.slug}</code> to confirm
              </Label>
              <Input
                id="confirm-delete-slug"
                value={typedSlug}
                onChange={(e) => setTypedSlug(e.target.value)}
                placeholder={workspace.slug}
                className="font-mono text-xs"
              />
            </div>
            {deleteMutation.error ? (
              <p className="text-xs text-destructive">{deleteMutation.error.message}</p>
            ) : null}
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setConfirmOpen(false)}
                disabled={deleteMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={!canDelete}
                onClick={() => deleteMutation.mutate()}
              >
                {deleteMutation.isPending ? 'Deleting...' : 'Delete permanently'}
              </Button>
            </div>
          </div>
        </Dialog>
      </CardContent>
    </Card>
  )
}
