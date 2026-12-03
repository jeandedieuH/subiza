import { zodResolver } from '@hookform/resolvers/zod'
import {
  type CreateWorkspaceInput,
  createWorkspaceSchema,
  type SlugAvailabilityResponse,
  slugifyWorkspaceName,
  type WorkspaceSummary
} from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Building2, Check, Loader2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { checkWorkspaceSlugAvailability, createWorkspace } from '@/lib/api'
import { useUiStore } from '@/stores/ui-store'

export interface CreateWorkspaceFormProps {
  submitLabel?: string | undefined
  onCreated: (workspace: WorkspaceSummary) => void
  onCancel?: (() => void) | undefined
}

export function CreateWorkspaceForm({
  submitLabel = 'Create Workspace',
  onCreated,
  onCancel
}: CreateWorkspaceFormProps) {
  const queryClient = useQueryClient()
  const setActiveWorkspaceId = useUiStore((state) => state.setActiveWorkspaceId)
  const [slugCheck, setSlugCheck] = useState<{
    checking: boolean
    result: SlugAvailabilityResponse | null
  }>({ checking: false, result: null })

  const form = useForm<CreateWorkspaceInput>({
    resolver: zodResolver(createWorkspaceSchema),
    defaultValues: { name: '', slug: '' }
  })

  const workspaceName = form.watch('name')
  const workspaceSlug = form.watch('slug')
  const dirtySlug = form.formState.dirtyFields.slug

  useEffect(() => {
    if (!dirtySlug) {
      form.setValue('slug', slugifyWorkspaceName(workspaceName), { shouldValidate: false })
    }
  }, [workspaceName, dirtySlug, form])

  // Debounced live slug check against the server so conflicts surface before submit.
  useEffect(() => {
    const trimmed = workspaceSlug.trim().toLowerCase()
    if (trimmed.length < 2) {
      setSlugCheck({ checking: false, result: null })
      return
    }

    let cancelled = false
    setSlugCheck((prev) => ({ checking: true, result: prev.result }))

    const timer = setTimeout(() => {
      void checkWorkspaceSlugAvailability(trimmed)
        .then((res) => {
          if (!cancelled) setSlugCheck({ checking: false, result: res })
        })
        .catch(() => {
          if (!cancelled) setSlugCheck({ checking: false, result: null })
        })
    }, 300)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [workspaceSlug])

  const mutation = useMutation({
    mutationFn: createWorkspace,
    onSuccess: async ({ workspace }) => {
      setActiveWorkspaceId(workspace.id)
      await queryClient.invalidateQueries({ queryKey: ['workspaces'] })
      await queryClient.invalidateQueries({ queryKey: ['workspace-creation-eligibility'] })
      onCreated(workspace)
    }
  })

  const slugUnavailable =
    Boolean(slugCheck.result) &&
    slugCheck.result?.slug === workspaceSlug.trim().toLowerCase() &&
    !slugCheck.result.available

  return (
    <form onSubmit={form.handleSubmit((values) => mutation.mutate(values))} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="workspace-name">Workspace Name</Label>
        <Input id="workspace-name" placeholder="Acme Support" {...form.register('name')} />
        {form.formState.errors.name && (
          <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="workspace-slug">Workspace Slug</Label>
        <div className="relative">
          <Input
            id="workspace-slug"
            placeholder="acme-support"
            className="pr-8 font-mono text-xs"
            {...form.register('slug')}
          />
          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
            {slugCheck.checking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-subtle-foreground" />
            ) : slugCheck.result?.slug === workspaceSlug.trim().toLowerCase() ? (
              slugCheck.result.available ? (
                <Check className="h-3.5 w-3.5 text-success" />
              ) : (
                <X className="h-3.5 w-3.5 text-destructive" />
              )
            ) : null}
          </span>
        </div>
        {form.formState.errors.slug ? (
          <p className="text-xs text-destructive">{form.formState.errors.slug.message}</p>
        ) : slugUnavailable ? (
          <p className="text-xs text-destructive">{slugCheck.result?.reason}</p>
        ) : null}
      </div>

      {mutation.error && (
        <div className="rounded-md border border-destructive/30 bg-destructive-subtle px-3 py-2 text-xs text-destructive">
          {mutation.error.message}
        </div>
      )}

      <div className="flex items-center gap-2">
        {onCancel && (
          <Button type="button" variant="secondary" className="flex-1" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" className="flex-1" disabled={mutation.isPending || slugUnavailable}>
          <Building2 className="h-4 w-4" />
          {mutation.isPending ? 'Creating...' : submitLabel}
        </Button>
      </div>
    </form>
  )
}
