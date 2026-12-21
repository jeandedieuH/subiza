import { zodResolver } from '@hookform/resolvers/zod'
import { Trans, useLingui } from '@lingui/react/macro'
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
import { AuthAlert } from '@/components/auth/auth-alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { checkWorkspaceSlugAvailability, createWorkspace } from '@/lib/api'
import { toast } from '@/stores/toast-store'
import { useUiStore } from '@/stores/ui-store'

export interface CreateWorkspaceFormProps {
  submitLabel?: string | undefined
  onCreated: (workspace: WorkspaceSummary) => void
  onCancel?: (() => void) | undefined
}

export function CreateWorkspaceForm({
  submitLabel,
  onCreated,
  onCancel
}: CreateWorkspaceFormProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const resolvedSubmitLabel = submitLabel ?? t`Create Workspace`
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
    onSuccess: ({ workspace }) => {
      // Lock onboarding onto the newly created workspace BEFORE invalidating queries
      // so AppShell does not unmount InviteTeammatesStep when workspaces.length becomes 1.
      setActiveWorkspaceId(workspace.id)
      onCreated(workspace)
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] })
      void queryClient.invalidateQueries({ queryKey: ['workspace-creation-eligibility'] })
      toast.success(
        t`Workspace "${workspace.name}" created`,
        t`Next: invite your team or open your inbox.`
      )
    },
    onError: (err: Error) => {
      toast.error(t`Could not create workspace`, err.message)
    }
  })

  useEffect(() => {
    const subscription = form.watch(() => {
      if (mutation.isError) {
        mutation.reset()
      }
    })
    return () => subscription.unsubscribe()
  }, [form, mutation])

  const slugUnavailable =
    Boolean(slugCheck.result) &&
    slugCheck.result?.slug === workspaceSlug.trim().toLowerCase() &&
    !slugCheck.result.available
  const slugAvailable =
    Boolean(slugCheck.result) &&
    slugCheck.result?.slug === workspaceSlug.trim().toLowerCase() &&
    Boolean(slugCheck.result?.available)

  return (
    <form onSubmit={form.handleSubmit((values) => mutation.mutate(values))} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="workspace-name">
          <Trans>Workspace Name</Trans>
        </Label>
        <Input
          id="workspace-name"
          autoFocus
          placeholder="Acme Support"
          className="h-10 rounded-lg bg-card/80 px-3.5"
          {...form.register('name')}
        />
        {form.formState.errors.name && (
          <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="workspace-slug">
          <Trans>Workspace Slug</Trans>
        </Label>
        <div className="relative">
          <Input
            id="workspace-slug"
            placeholder="acme-support"
            className="h-10 rounded-lg bg-card/80 px-3.5 pr-9 font-mono text-xs"
            {...form.register('slug')}
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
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
        ) : slugAvailable ? (
          <p className="text-xs text-success">
            <Trans>Available — used for your workspace and Help Center URL.</Trans>
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            <Trans>Used for your workspace and Help Center URL.</Trans>
          </p>
        )}
      </div>

      {mutation.error && <AuthAlert tone="error" message={mutation.error.message} />}

      <div className="flex items-center gap-2 pt-1">
        {onCancel && (
          <Button
            type="button"
            variant="secondary"
            className="h-10 flex-1 rounded-lg"
            onClick={onCancel}
          >
            <Trans comment="Button to cancel creating a workspace">Cancel</Trans>
          </Button>
        )}
        <Button
          type="submit"
          className="h-10 flex-1 rounded-lg"
          disabled={mutation.isPending || slugUnavailable}
        >
          {mutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>
                <Trans comment="Loading state while creating a workspace">Creating...</Trans>
              </span>
            </>
          ) : (
            <>
              <Building2 className="h-4 w-4" aria-hidden="true" />
              <span>{resolvedSubmitLabel}</span>
            </>
          )}
        </Button>
      </div>
    </form>
  )
}
