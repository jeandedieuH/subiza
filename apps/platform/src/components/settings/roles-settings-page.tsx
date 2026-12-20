import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  CONVERSATION_CHANNEL_VALUES,
  CONVERSATION_SCOPE_VALUES,
  type ConversationScope,
  type CustomRoleDto,
  type CustomRolePermissionsInput
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Lock, Pencil, Plus, ShieldCheck, Trash2, Users, X } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { PlanGateCard } from '@/components/ui/plan-gate-card'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { i18n } from '@/i18n'
import { buildApiUrl, fetchWorkspaceMembers } from '@/lib/api'
import { useWorkspaceEntitlements } from '@/lib/use-entitlements'
import { useWorkspace } from '@/lib/workspace-context'
import { toast } from '@/stores/toast-store'

async function fetchRoles(workspaceId: string) {
  const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/roles`), {
    credentials: 'include'
  })
  if (res.status === 404) return { status: 'disabled' as const, roles: [] as CustomRoleDto[] }
  if (res.status === 403) return { status: 'forbidden' as const, roles: [] as CustomRoleDto[] }
  if (!res.ok) {
    const status = res.status
    throw new Error(i18n._(msg`Failed to load custom roles (${status})`))
  }
  const data = (await res.json()) as { roles: CustomRoleDto[] }
  return { status: 'ok' as const, roles: data.roles }
}

const DEFAULT_PERMISSIONS: CustomRolePermissionsInput = {
  conversationScope: 'all',
  allowedChannelIds: [],
  contactsAccess: 'write',
  reportsAccess: true,
  kbAccess: 'write',
  workflowsAccess: false,
  channelsAccess: false,
  settingsAccess: false
}

export function RolesSettingsPage() {
  const { t } = useLingui()
  const { workspaceId } = useWorkspace()
  const queryClient = useQueryClient()
  const { entitlements, hasFeature, isCloud } = useWorkspaceEntitlements(workspaceId)
  const canCustomRoles = hasFeature('customRoles')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [perms, setPerms] = useState<CustomRolePermissionsInput>(DEFAULT_PERMISSIONS)
  const [selectedUserId, setSelectedUserId] = useState('')
  const [selectedRoleId, setSelectedRoleId] = useState('')

  const rolesQuery = useQuery({
    queryKey: ['ee-roles', workspaceId],
    queryFn: () => fetchRoles(workspaceId ?? ''),
    enabled: Boolean(workspaceId && canCustomRoles)
  })

  const membersQuery = useQuery({
    queryKey: ['workspace-members', workspaceId],
    queryFn: () => fetchWorkspaceMembers(workspaceId ?? ''),
    enabled: Boolean(workspaceId && canCustomRoles)
  })

  function resetForm() {
    setEditingId(null)
    setName('')
    setDescription('')
    setPerms(DEFAULT_PERMISSIONS)
  }

  function startEdit(role: CustomRoleDto) {
    setEditingId(role.id)
    setName(role.name)
    setDescription(role.description ?? '')
    setPerms({
      conversationScope: role.permissions.conversationScope,
      allowedChannelIds: [...role.permissions.allowedChannelIds],
      contactsAccess: role.permissions.contactsAccess,
      reportsAccess: role.permissions.reportsAccess,
      kbAccess: role.permissions.kbAccess,
      workflowsAccess: role.permissions.workflowsAccess,
      channelsAccess: role.permissions.channelsAccess,
      settingsAccess: role.permissions.settingsAccess
    })
  }

  const saveRoleMutation = useMutation({
    mutationFn: async () => {
      const path = editingId
        ? `/api/v1/workspaces/${workspaceId}/ee/roles/${editingId}`
        : `/api/v1/workspaces/${workspaceId}/ee/roles`
      const res = await fetch(buildApiUrl(path), {
        method: editingId ? 'PATCH' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          permissions: perms
        })
      })
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(err.error ?? t`Could not save custom role`)
      }
      return res.json()
    },
    onSuccess: async () => {
      toast.success(editingId ? t`Custom role updated` : t`Custom role created`)
      resetForm()
      await queryClient.invalidateQueries({ queryKey: ['ee-roles', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to save role`, err.message)
  })

  const deleteRoleMutation = useMutation({
    mutationFn: async (roleId: string) => {
      const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/roles/${roleId}`), {
        method: 'DELETE',
        credentials: 'include'
      })
      if (!res.ok) throw new Error(t`Could not delete custom role`)
    },
    onSuccess: async () => {
      toast.success(t`Custom role deleted`)
      await queryClient.invalidateQueries({ queryKey: ['ee-roles', workspaceId] })
    }
  })

  const assignRoleMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/roles/assign`), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selectedUserId,
          customRoleId: selectedRoleId || null
        })
      })
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(err.error ?? t`Could not assign role`)
      }
      return res.json()
    },
    onSuccess: async () => {
      toast.success(t`Member role updated`)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['ee-roles', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['workspace-members', workspaceId] })
      ])
    },
    onError: (err) => toast.error(t`Role assignment failed`, err.message)
  })

  const roles = rolesQuery.data?.roles ?? []
  const members = membersQuery.data?.members ?? []
  const roleById = new Map(roles.map((r) => [r.id, r]))
  const blockedOnCloud =
    (entitlements && isCloud && !canCustomRoles) ||
    (isCloud && rolesQuery.data?.status === 'forbidden')

  return (
    <PageShell>
      <PageHeader
        title={t`Custom Roles & RBAC`}
        description={t`Define granular conversation visibility scopes, channel restrictions, and module permissions.`}
        badge={
          <Badge pill tone="accent">
            Enterprise
          </Badge>
        }
      />

      <PageContent maxWidth="lg">
        {blockedOnCloud ? (
          <PlanGateCard
            title={t`Custom Roles & RBAC require the Enterprise plan`}
            description={t`Control conversation visibility, channel access, and module-level permissions across your support organization.`}
            requiredPlan={t`Enterprise`}
            ctaLabel={t`Contact sales`}
            ctaHref="mailto:sales@subiza.com"
          />
        ) : rolesQuery.isLoading ? (
          <Skeleton className="h-64 w-full rounded-xl" />
        ) : rolesQuery.data?.status === 'disabled' ? (
          <EmptyState
            icon={<Lock className="h-4 w-4" />}
            title={t`Enterprise license required`}
            description={t`Custom RBAC roles are part of Subiza Enterprise (/ee). Set SUBIZA_LICENSE_KEY to enable this module.`}
          />
        ) : (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  {editingId ? (
                    <Pencil className="h-4 w-4 text-primary-text" />
                  ) : (
                    <Plus className="h-4 w-4 text-primary-text" />
                  )}
                  {editingId ? <Trans>Edit Custom Role</Trans> : <Trans>Create Custom Role</Trans>}
                </CardTitle>
                <CardDescription>
                  <Trans>
                    Restrict agent visibility across REST search, inbox views, and WebSocket
                    streams.
                  </Trans>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="role-name">
                      <Trans>Role Name</Trans>
                    </Label>
                    <Input
                      id="role-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={t`Tier 1 Support`}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="role-scope">
                      <Trans>Conversation Scope</Trans>
                    </Label>
                    <Select
                      id="role-scope"
                      value={perms.conversationScope}
                      onChange={(e) =>
                        setPerms((p) => ({
                          ...p,
                          conversationScope: e.target.value as ConversationScope
                        }))
                      }
                    >
                      {CONVERSATION_SCOPE_VALUES.map((scope) => (
                        <option key={scope} value={scope}>
                          {scope}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="role-desc">
                    <Trans>Description</Trans>
                  </Label>
                  <Input
                    id="role-desc"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={t`Can only access assigned conversations and read-only contacts`}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="role-contacts">
                      <Trans>Contacts Access</Trans>
                    </Label>
                    <Select
                      id="role-contacts"
                      value={perms.contactsAccess}
                      onChange={(e) =>
                        setPerms((p) => ({
                          ...p,
                          contactsAccess: e.target.value as 'none' | 'read' | 'write'
                        }))
                      }
                    >
                      <option value="write">{t`Write`}</option>
                      <option value="read">{t`Read only`}</option>
                      <option value="none">{t`None`}</option>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="role-kb">
                      <Trans>Knowledge Base</Trans>
                    </Label>
                    <Select
                      id="role-kb"
                      value={perms.kbAccess}
                      onChange={(e) =>
                        setPerms((p) => ({
                          ...p,
                          kbAccess: e.target.value as 'none' | 'read' | 'write'
                        }))
                      }
                    >
                      <option value="write">{t`Write`}</option>
                      <option value="read">{t`Read only`}</option>
                      <option value="none">{t`None`}</option>
                    </Select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={perms.reportsAccess}
                      onChange={(e) => setPerms((p) => ({ ...p, reportsAccess: e.target.checked }))}
                      className="accent-primary"
                    />
                    <Trans>Reports &amp; Analytics</Trans>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={perms.workflowsAccess}
                      onChange={(e) =>
                        setPerms((p) => ({ ...p, workflowsAccess: e.target.checked }))
                      }
                      className="accent-primary"
                    />
                    <Trans>Workflows</Trans>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={perms.channelsAccess}
                      onChange={(e) =>
                        setPerms((p) => ({ ...p, channelsAccess: e.target.checked }))
                      }
                      className="accent-primary"
                    />
                    <Trans>Channels</Trans>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={perms.settingsAccess}
                      onChange={(e) =>
                        setPerms((p) => ({ ...p, settingsAccess: e.target.checked }))
                      }
                      className="accent-primary"
                    />
                    <Trans>Workspace Settings</Trans>
                  </label>
                </div>

                <div className="space-y-1.5">
                  <Label>
                    <Trans>Allowed Channels (leave empty for all)</Trans>
                  </Label>
                  <div className="flex flex-wrap gap-2">
                    {CONVERSATION_CHANNEL_VALUES.map((channel) => {
                      const active = perms.allowedChannelIds.includes(channel)
                      return (
                        <button
                          key={channel}
                          type="button"
                          onClick={() =>
                            setPerms((p) => ({
                              ...p,
                              allowedChannelIds: active
                                ? p.allowedChannelIds.filter((c) => c !== channel)
                                : [...p.allowedChannelIds, channel]
                            }))
                          }
                          className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs transition-colors ${
                            active
                              ? 'border-primary bg-primary-subtle text-primary-text'
                              : 'border-border bg-background text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {channel}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    disabled={!name.trim() || saveRoleMutation.isPending}
                    onClick={() => saveRoleMutation.mutate()}
                  >
                    {editingId ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    {editingId ? <Trans>Save Changes</Trans> : <Trans>Create Role</Trans>}
                  </Button>
                  {editingId ? (
                    <Button type="button" variant="outline" onClick={resetForm}>
                      <X className="h-3.5 w-3.5" /> <Trans>Cancel</Trans>
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-primary-text" />
                  <Trans>Assign Custom Role to Member</Trans>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap items-end gap-3">
                <div className="min-w-48 flex-1 space-y-1.5">
                  <Label htmlFor="assign-member">
                    <Trans>Member</Trans>
                  </Label>
                  <Select
                    id="assign-member"
                    value={selectedUserId}
                    onChange={(e) => setSelectedUserId(e.target.value)}
                  >
                    <option value="">{t`Select member...`}</option>
                    {members.map((m) => {
                      const assigned = m.customRoleId ? roleById.get(m.customRoleId)?.name : null
                      return (
                        <option key={m.userId} value={m.userId}>
                          {m.name} ({m.email}){assigned ? ` · ${assigned}` : ''}
                        </option>
                      )
                    })}
                  </Select>
                </div>

                <div className="min-w-48 flex-1 space-y-1.5">
                  <Label htmlFor="assign-role">
                    <Trans>Custom Role</Trans>
                  </Label>
                  <Select
                    id="assign-role"
                    value={selectedRoleId}
                    onChange={(e) => setSelectedRoleId(e.target.value)}
                  >
                    <option value="">{t`Default workspace role (no override)`}</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.permissions.conversationScope})
                      </option>
                    ))}
                  </Select>
                </div>

                <Button
                  type="button"
                  disabled={!selectedUserId || assignRoleMutation.isPending}
                  onClick={() => assignRoleMutation.mutate()}
                >
                  <Trans>Save Assignment</Trans>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-primary-text" />
                  <Trans>Defined Roles</Trans>
                </CardTitle>
              </CardHeader>
              <CardContent className="divide-y divide-border/70">
                {roles.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    <Trans>No custom roles created yet.</Trans>
                  </p>
                ) : (
                  roles.map((role) => (
                    <div key={role.id} className="flex items-center justify-between gap-4 py-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-foreground">{role.name}</span>
                          <Badge>{role.permissions.conversationScope}</Badge>
                          <Badge pill>
                            {role.assignedMemberCount} <Trans>members</Trans>
                          </Badge>
                        </div>
                        {role.description ? (
                          <p className="text-xs text-muted-foreground">{role.description}</p>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t`Edit role`}
                          onClick={() => startEdit(role)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t`Delete role`}
                          onClick={() => deleteRoleMutation.mutate(role.id)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </PageContent>
    </PageShell>
  )
}
