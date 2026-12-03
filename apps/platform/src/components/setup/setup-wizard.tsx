import { zodResolver } from '@hookform/resolvers/zod'
import { type InitializeSetupInput, initializeSetupSchema } from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ShieldCheck } from 'lucide-react'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { BrandIcon } from '@/components/brand/brand-logo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { initializeInstance } from '@/lib/api'
import { useUiStore } from '@/stores/ui-store'

function slugifyWorkspace(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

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
  const dirtySlug = form.formState.dirtyFields.workspaceSlug

  useEffect(() => {
    if (!dirtySlug) {
      form.setValue('workspaceSlug', slugifyWorkspace(workspaceName), { shouldValidate: false })
    }
  }, [workspaceName, dirtySlug, form])

  const mutation = useMutation({
    mutationFn: initializeInstance,
    onSuccess: async (data) => {
      setActiveWorkspaceId(data.workspace.id)
      await queryClient.invalidateQueries({ queryKey: ['setup-status'] })
      await queryClient.invalidateQueries({ queryKey: ['workspaces'] })
      onComplete()
    }
  })

  function handleSubmit(values: InitializeSetupInput) {
    mutation.mutate(values)
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-card">
            <BrandIcon className="h-6 w-6" />
          </div>
          <div className="flex items-center justify-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">Initialize Subiza</h1>
            <Badge tone="accent">M0</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Create the primary owner account and your first RLS-isolated workspace.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>First-Run Setup</CardTitle>
            <CardDescription>
              Passwords use Argon2id; workspace secrets are sealed with AES-256-GCM.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="ownerName">Your Name</Label>
                <Input id="ownerName" placeholder="Ada Lovelace" {...form.register('ownerName')} />
                {form.formState.errors.ownerName && (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.ownerName.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ownerEmail">Work Email</Label>
                <Input
                  id="ownerEmail"
                  type="email"
                  placeholder="ada@acme.dev"
                  {...form.register('ownerEmail')}
                />
                {form.formState.errors.ownerEmail && (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.ownerEmail.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ownerPassword">Password (min 10 chars)</Label>
                <Input
                  id="ownerPassword"
                  type="password"
                  placeholder="••••••••••••"
                  {...form.register('ownerPassword')}
                />
                {form.formState.errors.ownerPassword && (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.ownerPassword.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="workspaceName">Workspace Name</Label>
                  <Input
                    id="workspaceName"
                    placeholder="Acme Support"
                    {...form.register('workspaceName')}
                  />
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
                    className="font-mono text-xs"
                    {...form.register('workspaceSlug')}
                  />
                  {form.formState.errors.workspaceSlug && (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.workspaceSlug.message}
                    </p>
                  )}
                </div>
              </div>

              {mutation.error && (
                <div className="rounded-md border border-destructive/30 bg-destructive-subtle px-3 py-2 text-xs text-destructive">
                  {mutation.error.message}
                </div>
              )}

              <Button type="submit" className="w-full" disabled={mutation.isPending}>
                <ShieldCheck className="h-4 w-4" />
                {mutation.isPending ? 'Provisioning workspace...' : 'Create Owner & Workspace'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
