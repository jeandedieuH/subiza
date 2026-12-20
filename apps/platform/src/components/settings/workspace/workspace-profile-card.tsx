import { zodResolver } from '@hookform/resolvers/zod'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  type SlugAvailabilityResponse,
  type UpdateWorkspaceInput,
  type WorkspaceDetail,
  workspaceNameSchema,
  workspaceSlugSchema
} from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Building2, Check, Loader2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { checkWorkspaceSlugAvailability, updateWorkspace } from '@/lib/api'
import { toast } from '@/stores/toast-store'

const hostnamePattern =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

interface ProfileFormValues {
  name: string
  slug: string
  customDomain: string
}

export interface WorkspaceProfileCardProps {
  workspace: WorkspaceDetail
  isAdmin: boolean
}

export function WorkspaceProfileCard({ workspace, isAdmin }: WorkspaceProfileCardProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [slugCheck, setSlugCheck] = useState<{
    checking: boolean
    result: SlugAvailabilityResponse | null
  }>({ checking: false, result: null })

  const profileFormSchema = useMemo(
    () =>
      z.object({
        name: workspaceNameSchema,
        slug: workspaceSlugSchema,
        customDomain: z
          .string()
          .trim()
          .toLowerCase()
          .refine((value) => value === '' || hostnamePattern.test(value), {
            message: t`Enter a valid hostname (e.g. help.acme.com)`
          })
      }),
    [t]
  )

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: {
      name: workspace.name,
      slug: workspace.slug,
      customDomain: workspace.customDomain ?? ''
    }
  })

  // Keep form values synchronized when workspace profile updates.
  useEffect(() => {
    form.reset({
      name: workspace.name,
      slug: workspace.slug,
      customDomain: workspace.customDomain ?? ''
    })
    setSlugCheck({ checking: false, result: null })
  }, [workspace.name, workspace.slug, workspace.customDomain, form])

  const watchedSlug = form.watch('slug').trim().toLowerCase()
  const slugChanged = watchedSlug !== workspace.slug

  useEffect(() => {
    if (!isAdmin || !slugChanged || watchedSlug.length < 2) {
      setSlugCheck({ checking: false, result: null })
      return
    }

    let cancelled = false
    setSlugCheck((prev) => ({ checking: true, result: prev.result }))

    const timer = window.setTimeout(() => {
      void checkWorkspaceSlugAvailability(watchedSlug)
        .then((res) => {
          if (!cancelled) setSlugCheck({ checking: false, result: res })
        })
        .catch(() => {
          if (!cancelled) setSlugCheck({ checking: false, result: null })
        })
    }, 300)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [isAdmin, slugChanged, watchedSlug])

  const saveMutation = useMutation({
    mutationFn: (values: ProfileFormValues) => {
      const payload: UpdateWorkspaceInput = {
        name: values.name,
        slug: values.slug,
        customDomain: values.customDomain ? values.customDomain : null
      }
      return updateWorkspace({ workspaceId: workspace.id, data: payload })
    },
    onSuccess: async () => {
      toast.success(t`Workspace profile updated`)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workspaces'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspace.id] })
      ])
    },
    onError: (err) => toast.error(t`Failed to update workspace`, err.message)
  })

  const slugUnavailable =
    slugChanged &&
    Boolean(slugCheck.result) &&
    slugCheck.result?.slug === watchedSlug &&
    !slugCheck.result.available

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-primary-text" />
          <Trans>Workspace Profile</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>
            Manage your workspace display name, URL slug, and custom Help Center hostname.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
          className="space-y-4"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="ws-profile-name">
                <Trans>Workspace Name</Trans>
              </Label>
              <Input
                id="ws-profile-name"
                disabled={!isAdmin || saveMutation.isPending}
                {...form.register('name')}
              />
              {form.formState.errors.name ? (
                <p className="mt-1 text-xs text-destructive">
                  {form.formState.errors.name.message}
                </p>
              ) : null}
            </div>

            <div>
              <Label htmlFor="ws-profile-slug">
                <Trans>Workspace Slug</Trans>
              </Label>
              <div className="relative">
                <Input
                  id="ws-profile-slug"
                  disabled={!isAdmin || saveMutation.isPending}
                  className="pr-9 font-mono text-xs"
                  {...form.register('slug')}
                />
                {slugChanged ? (
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                    {slugCheck.checking ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-subtle-foreground" />
                    ) : slugCheck.result?.slug === watchedSlug ? (
                      slugCheck.result.available ? (
                        <Check className="h-3.5 w-3.5 text-success" />
                      ) : (
                        <X className="h-3.5 w-3.5 text-destructive" />
                      )
                    ) : null}
                  </span>
                ) : null}
              </div>
              {form.formState.errors.slug ? (
                <p className="mt-1 text-xs text-destructive">
                  {form.formState.errors.slug.message}
                </p>
              ) : slugUnavailable ? (
                <p className="mt-1 text-xs text-destructive">{slugCheck.result?.reason}</p>
              ) : (
                <p className="mt-1 type-micro text-subtle-foreground">
                  <Trans>
                    Used in <code className="font-mono">/help/{watchedSlug || workspace.slug}</code>{' '}
                    URLs.
                  </Trans>
                </p>
              )}
            </div>
          </div>

          <div>
            <Label htmlFor="ws-profile-domain">
              <Trans>Custom Help Center Domain (optional)</Trans>
            </Label>
            <Input
              id="ws-profile-domain"
              disabled={!isAdmin || saveMutation.isPending}
              placeholder="help.example.com"
              className="font-mono text-xs"
              {...form.register('customDomain')}
            />
            {form.formState.errors.customDomain ? (
              <p className="mt-1 text-xs text-destructive">
                {form.formState.errors.customDomain.message}
              </p>
            ) : (
              <p className="mt-1 type-micro text-subtle-foreground">
                <Trans>
                  Leave empty to serve the Help Center only on the workspace slug route.
                </Trans>
              </p>
            )}
          </div>

          {saveMutation.error ? (
            <p className="text-xs text-destructive">{saveMutation.error.message}</p>
          ) : null}

          {isAdmin ? (
            <div className="flex items-center justify-end gap-2">
              <Button
                type="submit"
                size="md"
                disabled={saveMutation.isPending || slugUnavailable || !form.formState.isDirty}
              >
                {saveMutation.isPending ? (
                  <Trans comment="Submit button loading state while saving workspace profile">
                    Saving...
                  </Trans>
                ) : (
                  <Trans>Save Profile</Trans>
                )}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-subtle-foreground">
              <Trans>Only workspace admins or owners can edit profile settings.</Trans>
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  )
}
