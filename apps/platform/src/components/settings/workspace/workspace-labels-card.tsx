import { Trans, useLingui } from '@lingui/react/macro'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Tag, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ColorPicker } from '@/components/ui/color-picker'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { deleteWorkspaceLabel, fetchWorkspaceLabels, upsertWorkspaceLabel } from '@/lib/api'
import { toast } from '@/stores/toast-store'

export function WorkspaceLabelsCard({
  workspaceId,
  isAdmin
}: {
  workspaceId: string
  isAdmin: boolean
}) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [title, setTitle] = useState('')
  const [colorHex, setColorHex] = useState('#6366F1')
  const [description, setDescription] = useState('')

  const labelsQuery = useQuery({
    queryKey: ['workspace-labels', workspaceId],
    queryFn: () => fetchWorkspaceLabels(workspaceId),
    enabled: Boolean(workspaceId)
  })

  const createMutation = useMutation({
    mutationFn: () =>
      upsertWorkspaceLabel(workspaceId, {
        title: title.trim(),
        colorHex,
        description: description.trim() || null,
        showInSidebar: true
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspace-labels', workspaceId] })
      toast.success(t`Label created`, title.trim())
      setTitle('')
      setDescription('')
    },
    onError: (err) => {
      toast.error(
        t`Could not create label`,
        err instanceof Error
          ? err.message
          : t({ message: 'Failed', comment: 'Fallback error detail when creating a label fails' })
      )
    }
  })

  const deleteMutation = useMutation({
    mutationFn: (labelId: string) => deleteWorkspaceLabel(workspaceId, labelId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workspace-labels', workspaceId] })
      toast.success(t`Label deleted`)
    }
  })

  const labels = labelsQuery.data?.labels ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Tag className="h-4 w-4 text-primary-text" />
          <Trans>Managed Labels</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>
            Define standardized conversation labels with colors for consistent triage and filtering.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!title.trim()) return
            createMutation.mutate()
          }}
          className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end"
        >
          <div className="space-y-1">
            <Label htmlFor="label-title">
              <Trans comment="Input label for the conversation label name">Label Title</Trans>
            </Label>
            <Input
              id="label-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t({
                message: 'billing',
                comment: 'Example conversation label title placeholder'
              })}
              required
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="label-desc">
              <Trans comment="Input label for the conversation label description">
                Description
              </Trans>
            </Label>
            <Input
              id="label-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t`Optional description`}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="label-color">
              <Trans comment="Input label for the conversation label color picker">Color</Trans>
            </Label>
            <ColorPicker
              id="label-color"
              value={colorHex}
              onChange={setColorHex}
              className="w-full sm:w-auto"
              triggerClassName="w-full sm:w-36"
            />
          </div>
          <Button type="submit" disabled={createMutation.isPending}>
            <Plus className="h-3.5 w-3.5" />
            <Trans>Add Label</Trans>
          </Button>
        </form>

        {labels.length > 0 ? (
          <div className="divide-y divide-border/70 rounded-xl border border-border/80">
            {labels.map((lbl) => (
              <div
                key={lbl.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full border border-black/15"
                    style={{ backgroundColor: lbl.colorHex }}
                  />
                  <span className="font-semibold text-foreground">{lbl.title}</span>
                  <span className="font-mono type-micro text-subtle-foreground">{lbl.slug}</span>
                  {lbl.description ? (
                    <span className="truncate text-muted-foreground">— {lbl.description}</span>
                  ) : null}
                </div>
                {isAdmin ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => deleteMutation.mutate(lbl.id)}
                    aria-label={t({
                      message: `Delete label ${lbl.title}`,
                      comment: 'Aria label for button that deletes a conversation label'
                    })}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-subtle-foreground">
            <Trans>No managed labels created yet.</Trans>
          </p>
        )}
      </CardContent>
    </Card>
  )
}
