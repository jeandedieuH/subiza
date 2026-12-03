import { zodResolver } from '@hookform/resolvers/zod'
import {
  type InitializeSetupInput,
  initializeSetupSchema,
  slugifyWorkspaceName
} from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Building2, Loader2, Mail, ShieldCheck, User } from 'lucide-react'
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
import { useUiStore } from '@/stores/ui-store'

export function SetupWizard({ onComplete }: { onComplete: () => void }) {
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
      onComplete()
    }
  })

  function handleSubmit(values: InitializeSetupInput) {
    mutation.mutate(values)
  }

  return (
    <AuthShell
      variant="setup"
      deploymentMode="self-hosted"
      maxWidth="md"
      title="Initialize Subiza"
      headerBadge={<Badge tone="accent">First-run</Badge>}
      description="Create the primary owner account and provision your first RLS-isolated workspace."
    >
      <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-5">
        <div className="space-y-3.5">
          <div className="flex items-center gap-2 font-mono type-caption font-medium uppercase tracking-wider text-subtle-foreground">
            <span>Owner Account</span>
            <span className="h-px flex-1 bg-border/80" />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ownerName">Your Name</Label>
            <div className="relative">
              <User
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle-foreground"
                aria-hidden="true"
              />
              <Input
                id="ownerName"
                autoComplete="name"
                autoFocus
                placeholder="Ada Lovelace"
                className="h-10 rounded-lg pl-9"
                {...form.register('ownerName')}
              />
            </div>
            {form.formState.errors.ownerName && (
              <p className="text-xs text-destructive">{form.formState.errors.ownerName.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ownerEmail">Work Email</Label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle-foreground"
                aria-hidden="true"
              />
              <Input
                id="ownerEmail"
                type="email"
                autoComplete="email"
                placeholder="ada@acme.dev"
                className="h-10 rounded-lg pl-9"
                {...form.register('ownerEmail')}
              />
            </div>
            {form.formState.errors.ownerEmail && (
              <p className="text-xs text-destructive">{form.formState.errors.ownerEmail.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ownerPassword">Password</Label>
            <PasswordInput
              id="ownerPassword"
              autoComplete="new-password"
              placeholder="••••••••••••"
              className="h-10 rounded-lg"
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
            <span>First Workspace</span>
            <span className="h-px flex-1 bg-border/80" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="workspaceName">Workspace Name</Label>
              <div className="relative">
                <Building2
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="workspaceName"
                  placeholder="Acme Support"
                  className="h-10 rounded-lg pl-9"
                  {...form.register('workspaceName')}
                />
              </div>
              {form.formState.errors.workspaceName && (
                <p className="text-xs text-destructive">
                  {form.formState.errors.workspaceName.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="workspaceSlug">Slug</Label>
              <Input
                id="workspaceSlug"
                placeholder="acme-support"
                className="h-10 rounded-lg font-mono text-xs"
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
              <span>Provisioning workspace...</span>
            </>
          ) : (
            <>
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Create Owner &amp; Workspace</span>
            </>
          )}
        </Button>
      </form>
    </AuthShell>
  )
}
