import { zodResolver } from '@hookform/resolvers/zod'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  type InitializeSetupInput,
  initializeSetupSchema,
  slugifyWorkspaceName
} from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, ShieldCheck } from 'lucide-react'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { AuthAlert } from '@/components/auth/auth-alert'
import { AuthShell } from '@/components/auth/auth-shell'
import { PasswordInput } from '@/components/auth/password-input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { initializeInstance } from '@/lib/api'
import { toast } from '@/stores/toast-store'
import { useUiStore } from '@/stores/ui-store'

export function SetupWizard({ onComplete }: { onComplete: () => void }) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const setActiveWorkspaceId = useUiStore((state) => state.setActiveWorkspaceId)

  const form = useForm<InitializeSetupInput>({
    resolver: zodResolver(initializeSetupSchema),
    defaultValues: {
      ownerName: '',
      ownerEmail: '',
      ownerPassword: '',
      workspaceName: '',
      workspaceSlug: ''
    }
  })

  const workspaceName = form.watch('workspaceName')
  const ownerPassword = form.watch('ownerPassword')
  const dirtySlug = form.formState.dirtyFields.workspaceSlug

  useEffect(() => {
    if (!dirtySlug) {
      form.setValue('workspaceSlug', slugifyWorkspaceName(workspaceName), {
        shouldValidate: false
      })
    }
  }, [workspaceName, dirtySlug, form])

  const mutation = useMutation({
    mutationFn: initializeInstance,
    onSuccess: async (data) => {
      setActiveWorkspaceId(data.workspace.id)
      await queryClient.invalidateQueries({ queryKey: ['setup-status'] })
      await queryClient.invalidateQueries({ queryKey: ['instance-info'] })
      await queryClient.invalidateQueries({ queryKey: ['workspaces'] })
      toast.success(
        t`${data.workspace.name} initialized`,
        t`Owner account ready. Opening your workspace...`
      )
      onComplete()
    },
    onError: (err: Error) => {
      toast.error(t`Initialization failed`, err.message)
    }
  })

  function handleSubmit(values: InitializeSetupInput) {
    mutation.mutate(values)
  }

  useEffect(() => {
    const subscription = form.watch(() => {
      if (mutation.isError) {
        mutation.reset()
      }
    })
    return () => subscription.unsubscribe()
  }, [form, mutation])

  return (
    <AuthShell
      maxWidth="md"
      title={t`Initialize Subiza`}
      headerBadge={
        <Badge tone="accent">
          <Trans comment="Badge indicating initial instance setup">First-run</Trans>
        </Badge>
      }
      steps={[
        { label: t`Owner & Workspace`, status: 'current' },
        { label: t`Open Inbox`, status: 'upcoming' }
      ]}
      description={t`Create the primary owner account and provision your first RLS-isolated workspace.`}
      nextStepHint={t`Next: Your owner account and first RLS-isolated workspace will be provisioned and opened automatically.`}
    >
      <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-5">
        <div className="space-y-3.5">
          <div className="flex items-center gap-2 font-mono type-caption font-medium uppercase tracking-wider text-subtle-foreground">
            <span>
              <Trans>Owner Account</Trans>
            </span>
            <span className="h-px flex-1 bg-border/80" />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ownerName">
              <Trans>Your Name</Trans>
            </Label>
            <Input
              id="ownerName"
              autoComplete="name"
              autoFocus
              placeholder="Ada Lovelace"
              className="h-10 rounded-lg bg-card/80 px-3.5"
              {...form.register('ownerName')}
            />
            {form.formState.errors.ownerName && (
              <p className="text-xs text-destructive">{form.formState.errors.ownerName.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ownerEmail">
              <Trans>Work Email</Trans>
            </Label>
            <Input
              id="ownerEmail"
              type="email"
              autoComplete="email"
              placeholder="ada@acme.dev"
              className="h-10 rounded-lg bg-card/80 px-3.5"
              {...form.register('ownerEmail')}
            />
            {form.formState.errors.ownerEmail && (
              <p className="text-xs text-destructive">{form.formState.errors.ownerEmail.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ownerPassword">
              <Trans>Password</Trans>
            </Label>
            <PasswordInput
              id="ownerPassword"
              autoComplete="new-password"
              placeholder="••••••••••••"
              showStrength
              strengthValue={ownerPassword}
              {...form.register('ownerPassword')}
            />
            {form.formState.errors.ownerPassword && (
              <p className="text-xs text-destructive">
                {form.formState.errors.ownerPassword.message}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-3.5">
          <div className="flex items-center gap-2 font-mono type-caption font-medium uppercase tracking-wider text-subtle-foreground">
            <span>
              <Trans>First Workspace</Trans>
            </span>
            <span className="h-px flex-1 bg-border/80" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="workspaceName">
                <Trans>Workspace Name</Trans>
              </Label>
              <Input
                id="workspaceName"
                placeholder="Acme Support"
                className="h-10 rounded-lg bg-card/80 px-3.5"
                {...form.register('workspaceName')}
              />
              {form.formState.errors.workspaceName && (
                <p className="text-xs text-destructive">
                  {form.formState.errors.workspaceName.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="workspaceSlug">
                <Trans comment="URL-safe identifier for the workspace">Slug</Trans>
              </Label>
              <Input
                id="workspaceSlug"
                placeholder="acme-support"
                className="h-10 rounded-lg bg-card/80 px-3.5 font-mono text-xs"
                {...form.register('workspaceSlug')}
              />
              {form.formState.errors.workspaceSlug && (
                <p className="text-xs text-destructive">
                  {form.formState.errors.workspaceSlug.message}
                </p>
              )}
            </div>
          </div>
        </div>

        {mutation.error && <AuthAlert tone="error" message={mutation.error.message} />}

        <Button
          type="submit"
          size="lg"
          className="h-10 w-full rounded-lg"
          disabled={mutation.isPending}
        >
          {mutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>
                <Trans>Provisioning workspace...</Trans>
              </span>
            </>
          ) : (
            <>
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>
                <Trans>Create Owner &amp; Workspace</Trans>
              </span>
            </>
          )}
        </Button>
      </form>
    </AuthShell>
  )
}
